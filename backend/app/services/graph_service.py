from collections import defaultdict
from typing import Any
import networkx as nx
import pandas as pd

from app.core.config import settings
from app.core.storage import write_json
from app.services.dataset_service import load_dataset_df


def build_transaction_graph(df: pd.DataFrame) -> nx.MultiDiGraph:
    G = nx.MultiDiGraph()
    for _, row in df.iterrows():
        src = str(row["src_account"])
        dst = str(row["dst_account"])
        if not G.has_node(src):
            G.add_node(src, total_in=0.0, total_out=0.0, fraud_txs=0)
        if not G.has_node(dst):
            G.add_node(dst, total_in=0.0, total_out=0.0, fraud_txs=0)

        amt = float(row["amount"])
        is_f = int(row["is_fraud"])
        G.nodes[src]["total_out"] += amt
        G.nodes[dst]["total_in"] += amt
        if is_f:
            G.nodes[src]["fraud_txs"] += 1
            G.nodes[dst]["fraud_txs"] += 1

        G.add_edge(
            src,
            dst,
            tx_id=str(row["tx_id"]),
            step=int(row["step"]),
            amount=amt,
            tx_type=str(row["tx_type"]),
            is_fraud=is_f,
        )
    return G


def detect_motifs(G: nx.MultiDiGraph) -> dict[str, list[dict[str, Any]]]:
    fan_out_accounts: list[dict[str, Any]] = []
    fan_in_accounts: list[dict[str, Any]] = []

    for node in G.nodes():
        out_edges = list(G.out_edges(node, data=True))
        in_edges = list(G.in_edges(node, data=True))
        unique_dst = len({v for _, v, _ in out_edges})
        unique_src = len({u for u, _, _ in in_edges})
        out_amt = sum(d["amount"] for _, _, d in out_edges)
        in_amt = sum(d["amount"] for _, _, d in in_edges)
        fraud_hits = G.nodes[node].get("fraud_txs", 0)

        if unique_dst >= 3:
            steps = [d["step"] for _, _, d in out_edges]
            fan_out_accounts.append({
                "account": node,
                "pattern": "fan_out_splitting",
                "unique_targets": unique_dst,
                "tx_count": len(out_edges),
                "total_outflow": round(out_amt, 2),
                "step_span": int(max(steps) - min(steps)) if steps else 0,
                "fraud_hits": fraud_hits,
            })

        if unique_src >= 3:
            steps = [d["step"] for _, _, d in in_edges]
            fan_in_accounts.append({
                "account": node,
                "pattern": "fan_in_consolidation",
                "unique_sources": unique_src,
                "tx_count": len(in_edges),
                "total_inflow": round(in_amt, 2),
                "step_span": int(max(steps) - min(steps)) if steps else 0,
                "fraud_hits": fraud_hits,
            })

    fan_out_accounts.sort(key=lambda x: (x["fraud_hits"], x["total_outflow"]), reverse=True)
    fan_in_accounts.sort(key=lambda x: (x["fraud_hits"], x["total_inflow"]), reverse=True)
    return {
        "fan_out": fan_out_accounts[:15],
        "fan_in": fan_in_accounts[:15],
    }


def trace_chronological_paths(
    G: nx.MultiDiGraph,
    start_account: str,
    max_hops: int = 3,
    max_paths: int = 25,
) -> list[dict[str, Any]]:
    if start_account not in G:
        return []

    paths: list[dict[str, Any]] = []
    queue: list[tuple[str, int, list[dict[str, Any]], set[str]]] = [(start_account, -1, [], {start_account})]

    while queue and len(paths) < max_paths:
        curr, last_step, hops, visited = queue.pop(0)
        if len(hops) >= max_hops:
            continue

        out_edges = sorted(G.out_edges(curr, data=True), key=lambda e: (e[2]["step"], -e[2]["amount"]))
        for u, v, data in out_edges[:8]:
            if data["step"] < last_step or v in visited:
                continue
            step_hop = {
                "tx_id": data["tx_id"],
                "from": u,
                "to": v,
                "step": data["step"],
                "amount": round(float(data["amount"]), 2),
                "tx_type": data["tx_type"],
                "is_fraud": data["is_fraud"],
            }
            new_hops = hops + [step_hop]
            paths.append({
                "origin": start_account,
                "terminal": v,
                "hop_count": len(new_hops),
                "total_flow": round(sum(h["amount"] for h in new_hops), 2),
                "min_step": new_hops[0]["step"],
                "max_step": new_hops[-1]["step"],
                "hops": new_hops,
            })
            if len(paths) >= max_paths:
                break
            queue.append((v, data["step"], new_hops, visited | {v}))

    paths.sort(key=lambda p: (p["hop_count"], p["total_flow"]), reverse=True)
    return paths[:max_paths]


def analyze_graph(
    dataset_id: str | None = None,
    focus_account: str | None = None,
    max_hops: int = 3,
) -> dict[str, Any]:
    ds_id, df, _ = load_dataset_df(dataset_id)
    G = build_transaction_graph(df)
    motifs = detect_motifs(G)

    # Choose default focus account: highest fraud involvement or top fan-out hub
    if not focus_account or focus_account not in G:
        fraud_df = df[df["is_fraud"] == 1]
        if not fraud_df.empty:
            top_src = fraud_df.groupby("src_account")["amount"].sum().idxmax()
            focus_account = str(top_src)
        elif motifs["fan_out"]:
            focus_account = motifs["fan_out"][0]["account"]
        else:
            focus_account = str(df.iloc[0]["src_account"])

    paths = trace_chronological_paths(G, focus_account, max_hops=max_hops, max_paths=20)

    # Build React Flow subgraph around focus_account (and any paths)
    sub_nodes: dict[str, int] = {focus_account: 0}
    sub_edges: list[dict[str, Any]] = []
    seen_tx: set[str] = set()

    for p in paths:
        for idx, h in enumerate(p["hops"]):
            if h["from"] not in sub_nodes:
                sub_nodes[h["from"]] = idx
            if h["to"] not in sub_nodes:
                sub_nodes[h["to"]] = idx + 1
            if h["tx_id"] not in seen_tx:
                seen_tx.add(h["tx_id"])
                sub_edges.append(h)

    # Also include direct incoming edges to focus_account for context
    for u, v, d in list(G.in_edges(focus_account, data=True))[:6]:
        if u not in sub_nodes:
            sub_nodes[u] = -1
        if d["tx_id"] not in seen_tx:
            seen_tx.add(d["tx_id"])
            sub_edges.append({
                "tx_id": d["tx_id"],
                "from": u,
                "to": v,
                "step": d["step"],
                "amount": round(float(d["amount"]), 2),
                "tx_type": d["tx_type"],
                "is_fraud": d["is_fraud"],
            })

    layer_counts: dict[int, int] = defaultdict(int)
    rf_nodes: list[dict[str, Any]] = []
    min_layer = min(sub_nodes.values()) if sub_nodes else 0
    for acct, layer in sorted(sub_nodes.items(), key=lambda x: (x[1], x[0])):
        col = layer - min_layer
        row_idx = layer_counts[col]
        layer_counts[col] += 1
        ndata = G.nodes[acct]
        is_focus = acct == focus_account
        rf_nodes.append({
            "id": acct,
            "data": {
                "label": acct,
                "total_in": round(float(ndata.get("total_in", 0.0)), 2),
                "total_out": round(float(ndata.get("total_out", 0.0)), 2),
                "fraud_txs": int(ndata.get("fraud_txs", 0)),
                "is_focus": is_focus,
            },
            "position": {"x": col * 260, "y": row_idx * 115},
            "style": {
                "background": "#064e3b" if is_focus else ("#450a0a" if ndata.get("fraud_txs", 0) > 0 else "#0f172a"),
                "color": "#f8fafc",
                "border": "2px solid #10b981" if is_focus else ("1px solid #ef4444" if ndata.get("fraud_txs", 0) > 0 else "1px solid #334155"),
                "borderRadius": "10px",
                "padding": "10px 14px",
                "fontSize": "12px",
                "fontWeight": 600,
                "width": 185,
            },
        })

    rf_edges = [
        {
            "id": e["tx_id"],
            "source": e["from"],
            "target": e["to"],
            "label": f"${e['amount']:,.0f} (t={e['step']})",
            "animated": bool(e["is_fraud"]),
            "style": {
                "stroke": "#ef4444" if e["is_fraud"] else "#64748b",
                "strokeWidth": 2.2 if e["is_fraud"] else 1.3,
            },
            "data": e,
        }
        for e in sub_edges[:60]
    ]

    result = {
        "dataset_id": ds_id,
        "focus_account": focus_account,
        "graph_stats": {
            "total_nodes": G.number_of_nodes(),
            "total_edges": G.number_of_edges(),
            "subgraph_nodes": len(rf_nodes),
            "subgraph_edges": len(rf_edges),
        },
        "motifs": motifs,
        "chronological_paths": paths[:12],
        "react_flow": {"nodes": rf_nodes, "edges": rf_edges},
    }
    write_json(settings.models_dir / "latest_graph_analysis.json", result)
    return result


def investigate_fund_flow(
    dataset_id: str | None = None,
    tx_id: str | None = None,
    account: str | None = None,
) -> dict[str, Any]:
    ds_id, df, _ = load_dataset_df(dataset_id)
    G = build_transaction_graph(df)

    orig_tx: dict[str, Any] | None = None
    focus = account
    if tx_id:
        match = df[df["tx_id"].astype(str) == str(tx_id)]
        if not match.empty:
            r = match.iloc[0]
            orig_tx = {
                "tx_id": str(r["tx_id"]),
                "step": int(r["step"]),
                "tx_type": str(r["tx_type"]),
                "amount": round(float(r["amount"]), 2),
                "src_account": str(r["src_account"]),
                "dst_account": str(r["dst_account"]),
                "is_fraud": int(r["is_fraud"]),
            }
            focus = str(r["src_account"])

    if not focus or focus not in G:
        fraud_df = df[df["is_fraud"] == 1]
        focus = str(fraud_df.iloc[0]["src_account"]) if not fraud_df.empty else str(df.iloc[0]["src_account"])

    paths = trace_chronological_paths(G, focus, max_hops=4, max_paths=20)
    connected_accounts = {focus}
    subsequent_transfers: list[dict[str, Any]] = []
    seen_tx: set[str] = set()
    cash_out_points: list[dict[str, Any]] = []

    for p in paths:
        for h in p["hops"]:
            connected_accounts.add(h["from"])
            connected_accounts.add(h["to"])
            if h["tx_id"] not in seen_tx:
                seen_tx.add(h["tx_id"])
                subsequent_transfers.append(h)
                if h["tx_type"] == "CASH_OUT" or G.out_degree(h["to"]) == 0:
                    cash_out_points.append({
                        "account": h["to"],
                        "via_tx_id": h["tx_id"],
                        "amount": h["amount"],
                        "tx_type": h["tx_type"],
                        "step": h["step"],
                    })

    account_balances = []
    for acct in sorted(connected_accounts):
        ndata = G.nodes[acct]
        obs_in = round(float(ndata.get("total_in", 0.0)), 2)
        obs_out = round(float(ndata.get("total_out", 0.0)), 2)
        rem = round(max(0.0, obs_in - obs_out), 2)
        account_balances.append({
            "account": acct,
            "observed_inflow": obs_in,
            "observed_outflow": obs_out,
            "observed_remaining_balance": rem,
            "fraud_tx_hits": int(ndata.get("fraud_txs", 0)),
            "is_suspicious": int(ndata.get("fraud_txs", 0)) > 0,
        })

    suspicious_accounts = [a["account"] for a in account_balances if a["is_suspicious"]]
    total_observed_transferred = round(sum(t["amount"] for t in subsequent_transfers), 2)

    missing_info = [
        "Off-platform external bank destination balances after CASH_OUT are not present in the dataset.",
        "Real-time core banking hold/freeze status is unavailable in offline CSV datasets.",
    ]

    return {
        "dataset_id": ds_id,
        "focus_account": focus,
        "original_transaction": orig_tx,
        "connected_accounts": sorted(connected_accounts),
        "suspicious_accounts": suspicious_accounts,
        "subsequent_transfers": subsequent_transfers,
        "account_balances": account_balances,
        "total_observed_amount_transferred": total_observed_transferred,
        "cash_out_points": cash_out_points[:10],
        "chronological_paths": paths[:10],
        "evidence_tx_ids": sorted(seen_tx),
        "missing_or_unavailable_information": missing_info,
    }
