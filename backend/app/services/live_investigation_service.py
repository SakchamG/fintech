from typing import Any
import numpy as np
import pandas as pd

from app.core.config import settings
from app.core.storage import read_csv, read_json
from app.services.dataset_service import load_dataset_df
from app.services.graph_service import build_transaction_graph, trace_chronological_paths
from app.services.ml_service import FEATURE_COLS, engineer_features, train_and_evaluate
from app.services.predictive_service import run_predictive_analysis


def _friendly_tx_reasons(feat: pd.Series, xgb_p: float, iso_p: float, out_deg: int, in_deg: int, hour: int) -> list[dict[str, str]]:
    reasons: list[dict[str, str]] = []
    if float(feat["dst_balance_spike_ratio"]) >= 2.0:
        reasons.append({
            "reason": "Receiver account balance jumped sharply after this transfer.",
            "evidence": f"dst_balance_spike_ratio = {float(feat['dst_balance_spike_ratio']):.2f}",
            "severity": "High",
        })
    if float(feat["src_balance_drain_pct"]) >= 0.7:
        reasons.append({
            "reason": f"Sender drained {float(feat['src_balance_drain_pct']) * 100:.0f}% of its available balance.",
            "evidence": f"src_balance_drain_pct = {float(feat['src_balance_drain_pct']):.2f}",
            "severity": "High",
        })
    if float(feat["amount_vs_src_avg"]) >= 2.5:
        reasons.append({
            "reason": f"Transfer amount is {float(feat['amount_vs_src_avg']):.1f}x the sender's historical average.",
            "evidence": f"amount_vs_src_avg = {float(feat['amount_vs_src_avg']):.2f}x",
            "severity": "High",
        })
    if float(feat["is_zero_dest_before"]) >= 1.0:
        reasons.append({
            "reason": "Receiver account had near-zero balance prior to receiving funds.",
            "evidence": "is_zero_dest_before = 1.0",
            "severity": "Medium",
        })
    if hour < 6 or hour >= 23:
        reasons.append({
            "reason": f"Unusual transaction hour ({hour:02d}:00 UTC).",
            "evidence": f"hour_mod_24 = {hour}",
            "severity": "Medium",
        })
    if out_deg >= 3 or in_deg >= 3:
        reasons.append({
            "reason": f"Account sits in a splitting/consolidation motif (out={out_deg}, in={in_deg}).",
            "evidence": f"out_degree={out_deg}, in_degree={in_deg}",
            "severity": "High",
        })
    if iso_p >= 0.65:
        reasons.append({
            "reason": "Isolation Forest flagged this transaction as statistically anomalous.",
            "evidence": f"anomaly_score = {iso_p:.3f}",
            "severity": "Medium",
        })
    if not reasons:
        reasons.append({
            "reason": "Transaction matches normal historical account behaviour.",
            "evidence": f"xgb_prob = {xgb_p:.3f}, anomaly = {iso_p:.3f}",
            "severity": "Low",
        })
    return reasons


def discover_risky_accounts(dataset_id: str | None = None) -> dict[str, Any]:
    ds_id, df, meta = load_dataset_df(dataset_id)
    ml_summary = train_and_evaluate(ds_id, force_retrain=False)
    scored_path = settings.models_dir / f"scored_{ds_id}.csv"
    scored_df = read_csv(scored_path) if scored_path.exists() else df.copy()
    if "ensemble_risk" not in scored_df.columns:
        scored_df["xgb_score"] = 0.5
        scored_df["rf_score"] = 0.5
        scored_df["anomaly_score"] = 0.5
        scored_df["ensemble_risk"] = 0.5

    G = build_transaction_graph(scored_df)
    accounts = sorted(set(scored_df["src_account"].astype(str)) | set(scored_df["dst_account"].astype(str)))

    risky_accounts: list[dict[str, Any]] = []
    for acct in accounts:
        mask = (scored_df["src_account"] == acct) | (scored_df["dst_account"] == acct)
        sub = scored_df[mask]
        if sub.empty:
            continue

        max_xgb = float(sub["xgb_score"].max())
        max_iso = float(sub["anomaly_score"].max())
        max_ens = float(sub["ensemble_risk"].max())
        fraud_hits = int((sub["is_fraud"] == 1).sum())
        in_deg = G.in_degree(acct)
        out_deg = G.out_degree(acct)
        total_in = float(sub.loc[sub["dst_account"] == acct, "amount"].sum())
        total_out = float(sub.loc[sub["src_account"] == acct, "amount"].sum())

        graph_bonus = 0.15 if (in_deg >= 3 or out_deg >= 3) else (0.05 if (in_deg + out_deg) >= 3 else 0.0)
        acct_risk = round(min(100.0, (0.65 * max_ens + 0.20 * max_iso + graph_bonus) * 100.0), 1)
        if acct_risk < 35.0 and fraud_hits == 0:
            continue

        pattern = "Fan-Out Hub" if out_deg >= 3 else ("Fan-In Exit" if in_deg >= 3 else ("Mule Relay" if in_deg >= 1 and out_deg >= 1 else "Endpoint"))
        risky_accounts.append({
            "account": acct,
            "account_risk_score": acct_risk,
            "risk_level": "Critical" if acct_risk >= 75 else ("High" if acct_risk >= 55 else "Medium"),
            "tx_count": int(len(sub)),
            "fraud_tx_hits": fraud_hits,
            "max_tx_xgb_prob": round(max_xgb, 4),
            "max_anomaly_score": round(max_iso, 4),
            "total_inflow": round(total_in, 2),
            "total_outflow": round(total_out, 2),
            "in_degree": int(in_deg),
            "out_degree": int(out_deg),
            "graph_pattern": pattern,
        })

    risky_accounts.sort(key=lambda r: (r["account_risk_score"], r["fraud_tx_hits"], r["total_inflow"] + r["total_outflow"]), reverse=True)

    return {
        "dataset_id": ds_id,
        "original_row_count": meta.get("original_row_count", len(df)),
        "working_row_count": len(df),
        "supervised_status": ml_summary.get("supervised_status", "trained"),
        "risky_accounts": risky_accounts[:40],
    }


def get_live_investigation_workspace(
    account: str | None = None,
    dataset_id: str | None = None,
    max_hops: int = 2,
) -> dict[str, Any]:
    ds_id, df, _ = load_dataset_df(dataset_id)
    ml_summary = train_and_evaluate(ds_id, force_retrain=False)
    scored_path = settings.models_dir / f"scored_{ds_id}.csv"
    scored_df = read_csv(scored_path) if scored_path.exists() else df.copy()
    X_feat = engineer_features(scored_df)
    G = build_transaction_graph(scored_df)

    # Pick default focus account if none supplied
    if not account or account not in G:
        fraud_sub = scored_df[scored_df["is_fraud"] == 1]
        if not fraud_sub.empty:
            account = str(fraud_sub.groupby("src_account")["amount"].sum().idxmax())
        else:
            account = str(scored_df.sort_values("ensemble_risk", ascending=False).iloc[0]["src_account"])

    # Expand connected subgraph up to max_hops (undirected neighbourhood for full context)
    connected = {account}
    frontier = {account}
    for _ in range(max(1, min(max_hops, 3))):
        next_frontier: set[str] = set()
        for node in frontier:
            for _, v in G.out_edges(node):
                if v not in connected:
                    connected.add(v)
                    next_frontier.add(v)
            for u, _ in G.in_edges(node):
                if u not in connected:
                    connected.add(u)
                    next_frontier.add(u)
        frontier = next_frontier
        if len(connected) >= 24:
            break

    sub_mask = scored_df["src_account"].isin(connected) & scored_df["dst_account"].isin(connected)
    sub_df = scored_df[sub_mask].drop_duplicates(subset=["tx_id"]).sort_values(["step", "tx_id"]).head(30)

    # Precompute predictive LSTM + GNN for this dataset
    pred_data = read_json(settings.models_dir / "latest_predictive.json")
    if not pred_data or pred_data.get("dataset_id") != ds_id:
        pred_data = run_predictive_analysis(ds_id)
    pred_map = {p["account"]: p for p in pred_data.get("predictions", [])}

    # Global SHAP weights for transaction-level attribution
    shap_weights = {s["feature"]: float(s["normalized_importance"]) for s in ml_summary.get("shap_importance", [])}

    # Build chronological transaction timeline with transaction-level model outputs
    timeline: list[dict[str, Any]] = []
    for idx, row in sub_df.iterrows():
        feat = X_feat.loc[idx]
        src = str(row["src_account"])
        dst = str(row["dst_account"])
        hour = int(row["step"]) % 24
        xgb_p = float(row.get("xgb_score", 0.5))
        rf_p = float(row.get("rf_score", 0.5))
        iso_p = float(row.get("anomaly_score", 0.5))
        ens = float(row.get("ensemble_risk", 0.5))
        risk_score = round(ens * 100.0, 1)
        out_deg = G.out_degree(src)
        in_deg = G.in_degree(dst)

        reasons = _friendly_tx_reasons(feat, xgb_p, iso_p, out_deg, in_deg, hour)
        shap_tx = []
        for col in FEATURE_COLS[:7]:
            val = float(feat[col])
            w = shap_weights.get(col, 0.05)
            contrib = round(min(1.0, abs(val) * (w + 0.1)), 3)
            shap_tx.append({
                "feature": col,
                "value": round(val, 3),
                "contribution": contrib,
                "level": "High" if contrib >= 0.45 else ("Medium" if contrib >= 0.18 else "Low"),
            })
        shap_tx.sort(key=lambda x: x["contribution"], reverse=True)

        timeline.append({
            "tx_id": str(row["tx_id"]),
            "step": int(row["step"]),
            "timestamp": str(row["timestamp"]),
            "tx_type": str(row["tx_type"]),
            "src_account": src,
            "dst_account": dst,
            "amount": round(float(row["amount"]), 2),
            "is_fraud_label": int(row["is_fraud"]),
            "risk_score": risk_score,
            "classification": "Suspicious" if (risk_score >= 55.0 or int(row["is_fraud"]) == 1) else "Normal",
            "supervised": {
                "status": ml_summary.get("supervised_status", "trained"),
                "xgb_prob": round(xgb_p, 4),
                "rf_prob": round(rf_p, 4),
                "classification": "Fraud" if xgb_p >= 0.5 else "Normal",
                "input_features": {c: round(float(feat[c]), 3) for c in FEATURE_COLS},
                "shap_contributions": shap_tx,
                "explanation": reasons[0]["reason"],
            },
            "isolation_forest": {
                "anomaly_score": round(iso_p, 4),
                "classification": "Anomalous" if iso_p >= 0.65 else "Normal",
                "explanation": (
                    f"Anomaly score {iso_p:.3f} exceeds 0.65 threshold due to unusual amount/balance pattern."
                    if iso_p >= 0.65
                    else f"Anomaly score {iso_p:.3f} is within normal statistical range."
                ),
            },
            "reasons": reasons,
        })

    # Account-level Graph + LSTM Intelligence
    acct_nodes: list[dict[str, Any]] = []
    # Layer nodes by distance from focus account
    layer_map = {account: 0}
    for t in timeline:
        if t["src_account"] in layer_map and t["dst_account"] not in layer_map:
            layer_map[t["dst_account"]] = layer_map[t["src_account"]] + 1
        elif t["dst_account"] in layer_map and t["src_account"] not in layer_map:
            layer_map[t["src_account"]] = max(0, layer_map[t["dst_account"]] - 1)
    for n in connected:
        layer_map.setdefault(n, 1)

    row_counts: dict[int, int] = {}
    for n in sorted(connected):
        col = layer_map[n]
        r = row_counts.get(col, 0)
        row_counts[col] = r + 1
        ndata = G.nodes[n]
        fraud_hits = int(ndata.get("fraud_txs", 0))
        acct_nodes.append({
            "id": n,
            "label": n,
            "is_focus": n == account,
            "is_suspicious": fraud_hits > 0,
            "in_degree": G.in_degree(n),
            "out_degree": G.out_degree(n),
            "total_in": round(float(ndata.get("total_in", 0.0)), 2),
            "total_out": round(float(ndata.get("total_out", 0.0)), 2),
            "position": {"x": col * 240, "y": r * 115},
        })

    # Build per-account intelligence lookup so clicking any account updates panel accurately
    account_intel: dict[str, Any] = {}
    for n in connected:
        paths = trace_chronological_paths(G, n, max_hops=3, max_paths=6)
        lstm_info = pred_map.get(n)
        in_d = G.in_degree(n)
        out_d = G.out_degree(n)
        n_txs = scored_df[(scored_df["src_account"] == n) | (scored_df["dst_account"] == n)].sort_values("step")
        seq_steps = [
            {"tx_id": str(r["tx_id"]), "step": int(r["step"]), "tx_type": str(r["tx_type"]), "amount": round(float(r["amount"]), 2)}
            for _, r in n_txs.tail(6).iterrows()
        ]
        account_intel[n] = {
            "account": n,
            "lstm": {
                "available": bool(lstm_info),
                "backend": pred_data.get("model_backend", "unavailable"),
                "sequence_supplied": seq_steps,
                "dissipation_probability": lstm_info["dissipation_probability"] if lstm_info else None,
                "confidence_band": lstm_info["confidence_band"] if lstm_info else None,
                "estimated_next_outflow": lstm_info["estimated_next_outflow"] if lstm_info else None,
                "explanation": (
                    f"LSTM analysed {len(seq_steps)} chronological transfers; estimated next outflow probability is {lstm_info['dissipation_probability']:.2f}."
                    if lstm_info
                    else "LSTM unavailable for this account (requires >= 2 outgoing sequential transactions)."
                ),
            },
            "graph": {
                "in_degree": in_d,
                "out_degree": out_d,
                "connected_account_count": len({v for _, v in G.out_edges(n)} | {u for u, _ in G.in_edges(n)}),
                "fan_out_detected": out_d >= 3,
                "fan_in_detected": in_d >= 3,
                "multi_hop_paths": paths[:4],
                "explanation": (
                    f"Account {n} has {in_d} incoming and {out_d} outgoing connections across {len(paths)} chronological multi-hop path(s)."
                ),
            },
            "history": [
                {
                    "tx_id": str(r["tx_id"]),
                    "step": int(r["step"]),
                    "tx_type": str(r["tx_type"]),
                    "amount": round(float(r["amount"]), 2),
                    "direction": "OUT" if str(r["src_account"]) == n else "IN",
                    "counterparty": str(r["dst_account"]) if str(r["src_account"]) == n else str(r["src_account"]),
                    "risk_score": round(float(r.get("ensemble_risk", 0.0)) * 100.0, 1),
                }
                for _, r in n_txs.iterrows()
            ],
        }

    # Build simple human-friendly labels (Origin / Account 1, Account 2...) while preserving original IDs
    ordered_accts: list[str] = []
    for t in timeline:
        if t["src_account"] not in ordered_accts:
            ordered_accts.append(t["src_account"])
        if t["dst_account"] not in ordered_accts:
            ordered_accts.append(t["dst_account"])
    for n in sorted(connected):
        if n not in ordered_accts:
            ordered_accts.append(n)

    simple_labels: dict[str, str] = {}
    acct_num = 1
    for a in ordered_accts:
        if G.in_degree(a) == 0 or (timeline and a == timeline[0]["src_account"] and G.in_degree(a) <= 1):
            simple_labels[a] = "Origin"
        else:
            simple_labels[a] = f"Account {acct_num}"
            acct_num += 1

    # Sankey nodes & links (grouped by layer)
    sankey_nodes = [
        {
            "id": n["id"],
            "simple_label": simple_labels.get(n["id"], n["id"]),
            "original_id": n["id"],
            "layer": layer_map.get(n["id"], 1),
            "is_suspicious": n["is_suspicious"],
            "total_in": n["total_in"],
            "total_out": n["total_out"],
        }
        for n in acct_nodes
    ]
    sankey_links = [
        {
            "tx_id": t["tx_id"],
            "source": t["src_account"],
            "target": t["dst_account"],
            "source_label": simple_labels.get(t["src_account"], t["src_account"]),
            "target_label": simple_labels.get(t["dst_account"], t["dst_account"]),
            "amount": t["amount"],
            "step": t["step"],
            "timestamp": t["timestamp"],
            "risk_score": t["risk_score"],
            "is_suspicious": t["classification"] == "Suspicious",
        }
        for t in timeline
    ]

    # Chronological Transaction Journey cards
    journey_steps = []
    for idx, t in enumerate(timeline):
        s_lbl = simple_labels.get(t["src_account"], t["src_account"])
        d_lbl = simple_labels.get(t["dst_account"], t["dst_account"])
        journey_steps.append({
            "step_number": idx + 1,
            "tx_id": t["tx_id"],
            "time_step": t["step"],
            "timestamp": t["timestamp"],
            "title": f"Step {idx + 1}: {s_lbl} sends ${t['amount']:,.2f} to {d_lbl}",
            "subtitle": f"{t['src_account']} → {t['dst_account']} ({t['tx_type']})",
            "amount": t["amount"],
            "risk_score": t["risk_score"],
            "is_suspicious": t["classification"] == "Suspicious",
            "tx_index": idx,
        })

    # Fund Distribution (distinguish unique original funds vs gross transaction volume)
    gross_volume = round(sum(t["amount"] for t in timeline), 2)
    root_accts = {a for a in ordered_accts if simple_labels.get(a) == "Origin"} or ({timeline[0]["src_account"]} if timeline else set())
    unique_original_funds = round(sum(t["amount"] for t in timeline if t["src_account"] in root_accts), 2)
    dist_accounts = []
    for a in ordered_accts:
        obs_in = round(sum(t["amount"] for t in timeline if t["dst_account"] == a), 2)
        obs_out = round(sum(t["amount"] for t in timeline if t["src_account"] == a), 2)
        known_rem = round(max(0.0, obs_in - obs_out), 2) if obs_in > 0 else None
        external_out = obs_out if G.out_degree(a) == 0 or any(t["tx_type"] == "CASH_OUT" and t["src_account"] == a for t in timeline) else 0.0
        dist_accounts.append({
            "account": a,
            "simple_label": simple_labels.get(a, a),
            "observed_inflow": obs_in,
            "observed_outflow": obs_out,
            "known_remaining_balance": known_rem,
            "transferred_to_connected": round(max(0.0, obs_out - external_out), 2),
            "unobserved_external_destination": round(external_out, 2),
        })

    return {
        "dataset_id": ds_id,
        "focus_account": account,
        "max_hops": max_hops,
        "supervised_status": ml_summary.get("supervised_status", "trained"),
        "simple_labels": simple_labels,
        "nodes": acct_nodes,
        "timeline": timeline,
        "sankey": {"nodes": sankey_nodes, "links": sankey_links},
        "journey_steps": journey_steps,
        "fund_distribution": {
            "unique_original_funds": unique_original_funds,
            "gross_transaction_volume": gross_volume,
            "accounts": dist_accounts,
            "integrity_note": "Unique original funds count only initial entry transfers to avoid double-counting multi-hop relays. Unknown balances are not estimated as actual balances.",
        },
        "account_intel": account_intel,
    }
