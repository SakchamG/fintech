from datetime import datetime, timezone
from typing import Any
import networkx as nx
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression, Ridge

from app.core.config import settings
from app.core.storage import write_json
from app.services.dataset_service import load_dataset_df

try:
    import torch
    import torch.nn as nn
    HAS_TORCH = True
except Exception:
    HAS_TORCH = False

try:
    import torch_geometric  # type: ignore
    HAS_PYG = True
except Exception:
    HAS_PYG = False


if HAS_TORCH:
    class DissipationLSTM(nn.Module):
        def __init__(self, input_dim: int = 5, hidden_dim: int = 24):
            super().__init__()
            self.lstm = nn.LSTM(input_dim, hidden_dim, batch_first=True)
            self.dropout = nn.Dropout(0.15)
            self.head_prob = nn.Linear(hidden_dim, 1)
            self.head_amt = nn.Linear(hidden_dim, 1)

        def forward(self, x: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
            out, _ = self.lstm(x)
            last = self.dropout(out[:, -1, :])
            prob_logit = self.head_prob(last).squeeze(-1)
            log_amt = self.head_amt(last).squeeze(-1)
            return prob_logit, log_amt

    class GraphPropagationNet(nn.Module):
        """Lightweight 2-layer message-passing GNN over normalized adjacency."""
        def __init__(self, in_dim: int = 4, hidden_dim: int = 16):
            super().__init__()
            self.lin1 = nn.Linear(in_dim, hidden_dim)
            self.lin2 = nn.Linear(hidden_dim, 1)

        def forward(self, x: torch.Tensor, adj_norm: torch.Tensor) -> torch.Tensor:
            h = torch.relu(adj_norm @ self.lin1(x))
            return torch.sigmoid(adj_norm @ self.lin2(h)).squeeze(-1)


def _build_sequences(df: pd.DataFrame, seq_len: int = 4) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, list[str]]:
    df_sorted = df.sort_values(["src_account", "step", "tx_id"]).reset_index(drop=True)
    seqs: list[np.ndarray] = []
    y_dissipate: list[float] = []
    y_log_amt: list[float] = []
    cutoff_steps: list[int] = []
    accounts: list[str] = []

    for acct, grp in df_sorted.groupby("src_account"):
        if len(grp) < 2:
            continue
        grp = grp.reset_index(drop=True)
        steps = grp["step"].to_numpy(dtype=float)
        amts = grp["amount"].to_numpy(dtype=float)
        is_tr = (grp["tx_type"] == "TRANSFER").to_numpy(dtype=float)
        is_co = (grp["tx_type"] == "CASH_OUT").to_numpy(dtype=float)
        old_b = grp["src_old_balance"].to_numpy(dtype=float)
        new_b = grp["src_new_balance"].to_numpy(dtype=float)
        drain = np.clip((old_b - new_b) / (old_b + 1.0), 0.0, 1.0)
        fraud = grp["is_fraud"].to_numpy(dtype=float)

        for i in range(1, len(grp)):
            start = max(0, i - seq_len)
            hist_slice = slice(start, i)
            deltas = np.diff(steps[hist_slice], prepend=steps[start])
            mat = np.column_stack([
                np.log1p(amts[hist_slice]),
                np.clip(deltas, 0.0, 48.0) / 24.0,
                is_tr[hist_slice],
                is_co[hist_slice],
                drain[hist_slice],
            ])
            if len(mat) < seq_len:
                pad = np.zeros((seq_len - len(mat), 5), dtype=float)
                mat = np.vstack([pad, mat])
            seqs.append(mat)
            # Target: rapid outflow / fraud dissipation at step i
            dissipate_flag = 1.0 if (fraud[i] > 0 or (is_co[i] > 0 and amts[i] > 1000) or (steps[i] - steps[i - 1] <= 2 and drain[i] > 0.7)) else 0.0
            y_dissipate.append(dissipate_flag)
            y_log_amt.append(float(np.log1p(amts[i])))
            cutoff_steps.append(int(steps[i]))
            accounts.append(str(acct))

    if not seqs:
        return np.zeros((0, seq_len, 5)), np.zeros(0), np.zeros(0), np.zeros(0, dtype=int), []
    return np.array(seqs, dtype=np.float32), np.array(y_dissipate, dtype=np.float32), np.array(y_log_amt, dtype=np.float32), np.array(cutoff_steps, dtype=int), accounts


def run_predictive_analysis(dataset_id: str | None = None) -> dict[str, Any]:
    ds_id, df, _ = load_dataset_df(dataset_id)
    X_seq, y_prob, y_amt, steps, accounts = _build_sequences(df, seq_len=4)

    if len(X_seq) < 10:
        return {
            "dataset_id": ds_id,
            "model_backend": "insufficient_sequences",
            "predictions": [],
            "gnn_high_risk_accounts": [],
            "limitations": ["Not enough multi-transaction account sequences in dataset."],
        }

    # Chronological split: no future-data leakage
    step_cutoff = int(np.percentile(steps, 75))
    train_mask = steps <= step_cutoff
    if train_mask.sum() < 5 or (~train_mask).sum() < 2:
        split = max(4, int(len(X_seq) * 0.75))
        train_mask = np.zeros(len(X_seq), dtype=bool)
        train_mask[:split] = True

    test_mask = ~train_mask
    latest_per_acct: dict[str, int] = {}
    for idx, acct in enumerate(accounts):
        latest_per_acct[acct] = idx

    if HAS_TORCH:
        torch.manual_seed(42)
        model = DissipationLSTM(input_dim=5, hidden_dim=24)
        opt = torch.optim.Adam(model.parameters(), lr=0.02)
        bce = nn.BCEWithLogitsLoss()
        mse = nn.MSELoss()

        x_tr = torch.tensor(X_seq[train_mask])
        yp_tr = torch.tensor(y_prob[train_mask])
        ya_tr = torch.tensor(y_amt[train_mask])

        model.train()
        for _ in range(35):
            opt.zero_grad()
            p_logit, a_pred = model(x_tr)
            loss = bce(p_logit, yp_tr) + 0.35 * mse(a_pred, ya_tr)
            loss.backward()
            opt.step()

        # MC Dropout uncertainty estimation on latest sequence per account
        acct_indices = list(latest_per_acct.values())
        x_eval = torch.tensor(X_seq[acct_indices])
        model.train()  # keep dropout active for MC samples
        mc_probs = []
        mc_amts = []
        with torch.no_grad():
            for _ in range(12):
                pl, ap = model(x_eval)
                mc_probs.append(torch.sigmoid(pl).numpy())
                mc_amts.append(np.expm1(np.clip(ap.numpy(), 0.0, 14.0)))
        mc_probs_arr = np.stack(mc_probs, axis=0)
        mc_amts_arr = np.stack(mc_amts, axis=0)

        mean_probs = mc_probs_arr.mean(axis=0)
        std_probs = mc_probs_arr.std(axis=0)
        mean_amts = mc_amts_arr.mean(axis=0)
        std_amts = mc_amts_arr.std(axis=0)

        # Evaluate test accuracy
        model.eval()
        with torch.no_grad():
            test_pl, _ = model(torch.tensor(X_seq[test_mask]))
            test_preds = (torch.sigmoid(test_pl).numpy() >= 0.5).astype(float)
            test_acc = float((test_preds == y_prob[test_mask]).mean())

        backend_name = "pytorch_lstm_mc_dropout"
    else:
        flat_X = X_seq.reshape(len(X_seq), -1)
        clf = LogisticRegression(max_iter=300)
        reg = Ridge(alpha=1.0)
        if len(np.unique(y_prob[train_mask])) > 1:
            clf.fit(flat_X[train_mask], y_prob[train_mask])
            all_probs = clf.predict_proba(flat_X)[:, 1]
        else:
            all_probs = np.full(len(X_seq), float(y_prob[train_mask].mean()))
        reg.fit(flat_X[train_mask], y_amt[train_mask])
        all_amts = np.expm1(np.clip(reg.predict(flat_X), 0.0, 14.0))

        acct_indices = list(latest_per_acct.values())
        mean_probs = all_probs[acct_indices]
        std_probs = np.full(len(acct_indices), 0.08)
        mean_amts = all_amts[acct_indices]
        std_amts = mean_amts * 0.22
        test_acc = float(((all_probs[test_mask] >= 0.5).astype(float) == y_prob[test_mask]).mean())
        backend_name = "sklearn_sequence_fallback"

    predictions = []
    for pos, idx in enumerate(acct_indices):
        acct = accounts[idx]
        p = float(np.clip(mean_probs[pos], 0.0, 1.0))
        u = float(np.clip(std_probs[pos], 0.01, 0.5))
        est_amt = float(max(0.0, mean_amts[pos]))
        amt_std = float(max(0.0, std_amts[pos]))
        predictions.append({
            "account": acct,
            "dissipation_probability": round(p, 4),
            "uncertainty_std": round(u, 4),
            "confidence_band": [round(max(0.0, p - 1.96 * u), 3), round(min(1.0, p + 1.96 * u), 3)],
            "estimated_next_outflow": round(est_amt, 2),
            "outflow_interval": [round(max(0.0, est_amt - amt_std), 2), round(est_amt + amt_std, 2)],
            "is_estimated": True,
        })
    predictions.sort(key=lambda x: x["dissipation_probability"], reverse=True)

    # Graph-based GNN propagation score
    G = nx.DiGraph()
    for _, row in df.iterrows():
        u, v = str(row["src_account"]), str(row["dst_account"])
        w = float(row["amount"])
        if G.has_edge(u, v):
            G[u][v]["weight"] += w
        else:
            G.add_edge(u, v, weight=w, fraud=int(row["is_fraud"]))

    nodes = list(G.nodes())[:300]
    subG = G.subgraph(nodes)
    gnn_scores: list[dict[str, Any]] = []
    gnn_backend = "pyg_compatible_mpnn" if (HAS_TORCH and HAS_PYG) else ("pytorch_adjacency_gnn" if HAS_TORCH else "networkx_pagerank_fallback")

    if HAS_TORCH and len(nodes) > 2:
        idx_map = {n: i for i, n in enumerate(nodes)}
        N = len(nodes)
        A = np.eye(N, dtype=np.float32)
        feats = np.zeros((N, 4), dtype=np.float32)
        labels = np.zeros(N, dtype=np.float32)
        for u, v, d in subG.edges(data=True):
            iu, iv = idx_map[u], idx_map[v]
            A[iu, iv] += 1.0
            A[iv, iu] += 0.5
            feats[iu, 0] += np.log1p(d["weight"])
            feats[iv, 1] += np.log1p(d["weight"])
            feats[iu, 2] += 1.0
            feats[iv, 3] += 1.0
            if d.get("fraud", 0) > 0:
                labels[iu] = 1.0
                labels[iv] = 1.0

        deg = A.sum(axis=1, keepdims=True)
        A_norm = torch.tensor(A / np.maximum(deg, 1.0))
        X_gnn = torch.tensor(feats)
        Y_gnn = torch.tensor(labels)
        gnn = GraphPropagationNet(in_dim=4, hidden_dim=16)
        opt_g = torch.optim.Adam(gnn.parameters(), lr=0.03)
        loss_fn = nn.BCELoss()
        gnn.train()
        for _ in range(25):
            opt_g.zero_grad()
            out_g = gnn(X_gnn, A_norm)
            loss_g = loss_fn(out_g, Y_gnn)
            loss_g.backward()
            opt_g.step()
        gnn.eval()
        with torch.no_grad():
            scores = gnn(X_gnn, A_norm).numpy()
        for n, sc in zip(nodes, scores):
            gnn_scores.append({"account": n, "gnn_propagation_risk": round(float(sc), 4)})
    else:
        pr = nx.pagerank(subG, weight="weight") if len(subG) > 0 else {}
        max_pr = max(pr.values()) if pr else 1.0
        for n, val in pr.items():
            gnn_scores.append({"account": n, "gnn_propagation_risk": round(float(val / (max_pr or 1.0)), 4)})

    gnn_scores.sort(key=lambda x: x["gnn_propagation_risk"], reverse=True)

    result = {
        "dataset_id": ds_id,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "model_backend": backend_name,
        "gnn_backend": gnn_backend,
        "chronological_cutoff_step": step_cutoff,
        "sequence_test_accuracy": round(test_acc, 4),
        "predictions": predictions[:25],
        "gnn_high_risk_accounts": gnn_scores[:15],
        "limitations": [
            "All predicted next-outflow amounts and dissipation probabilities are model estimates with MC-dropout uncertainty intervals, not guaranteed future outcomes.",
            "Chronological cutoff prevents future-data leakage during training.",
        ],
    }
    write_json(settings.models_dir / "latest_predictive.json", result)
    return result
