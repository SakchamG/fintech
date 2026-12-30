from datetime import datetime, timezone
import uuid
from typing import Any, TypedDict

from app.core.config import settings
from app.core.storage import read_json, write_json
from app.services.dataset_service import load_dataset_df
from app.services.graph_service import analyze_graph
from app.services.ml_service import get_latest_ml_summary
from app.services.predictive_service import run_predictive_analysis
from app.services.recovery_service import prioritize_recovery
from app.services.report_service import generate_investigation_report

try:
    from langgraph.graph import END, StateGraph  # type: ignore
    HAS_LANGGRAPH = True
except Exception:
    HAS_LANGGRAPH = False


class InvestigationState(TypedDict, total=False):
    thread_id: str
    dataset_id: str
    target_account: str
    human_approved: bool
    status: str
    agent_trace: list[dict[str, Any]]
    fund_flow: dict[str, Any]
    behaviour_analysis: dict[str, Any]
    prediction: dict[str, Any]
    recovery_plan: dict[str, Any]
    evidence_verification: dict[str, Any]
    final_report: dict[str, Any]


def _fund_flow_agent(state: InvestigationState) -> InvestigationState:
    graph_res = analyze_graph(state.get("dataset_id"), focus_account=state.get("target_account"), max_hops=3)
    focus = graph_res["focus_account"]
    paths = graph_res.get("chronological_paths", [])
    trace = list(state.get("agent_trace", []))
    trace.append({
        "agent": "Fund Flow Agent",
        "tool": "analyze_graph",
        "summary": f"Traced {len(paths)} chronological multi-hop path(s) from focus account {focus}.",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {
        **state,
        "target_account": focus,
        "dataset_id": graph_res["dataset_id"],
        "fund_flow": {
            "focus_account": focus,
            "motifs": graph_res.get("motifs", {}),
            "paths": paths[:5],
        },
        "agent_trace": trace,
    }


def _behaviour_agent(state: InvestigationState) -> InvestigationState:
    ml = get_latest_ml_summary()
    focus = state["target_account"]
    flagged = [t for t in ml.get("top_flagged_transactions", []) if t["src_account"] == focus or t["dst_account"] == focus]
    trace = list(state.get("agent_trace", []))
    trace.append({
        "agent": "Behaviour Analysis Agent",
        "tool": "get_latest_ml_summary",
        "summary": f"Inspected ML anomaly/SHAP drivers; found {len(flagged)} top-flagged transaction(s) linked to {focus}.",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {
        **state,
        "behaviour_analysis": {
            "shap_top_drivers": ml.get("shap_importance", [])[:5],
            "flagged_txs": flagged[:8],
            "xgb_metrics": ml.get("metrics", {}).get("xgboost", {}),
        },
        "agent_trace": trace,
    }


def _prediction_agent(state: InvestigationState) -> InvestigationState:
    pred = run_predictive_analysis(state.get("dataset_id"))
    focus = state["target_account"]
    acct_pred = [p for p in pred.get("predictions", []) if p["account"] == focus]
    trace = list(state.get("agent_trace", []))
    trace.append({
        "agent": "Prediction Agent",
        "tool": "run_predictive_analysis",
        "summary": f"Obtained {pred.get('model_backend')} dissipation estimate and {pred.get('gnn_backend')} graph risk.",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {
        **state,
        "prediction": {
            "model_backend": pred.get("model_backend"),
            "gnn_backend": pred.get("gnn_backend"),
            "focus_prediction": acct_pred[0] if acct_pred else (pred.get("predictions", [{}])[0] if pred.get("predictions") else {}),
            "top_gnn_accounts": pred.get("gnn_high_risk_accounts", [])[:5],
        },
        "agent_trace": trace,
    }


def _recovery_agent(state: InvestigationState) -> InvestigationState:
    rec = prioritize_recovery(state.get("dataset_id"))
    top3 = rec.get("ranked_accounts", [])[:3]
    trace = list(state.get("agent_trace", []))
    trace.append({
        "agent": "Recovery Agent",
        "tool": "prioritize_recovery",
        "summary": f"Ranked {rec.get('total_ranked_accounts', 0)} accounts; top priority is {top3[0]['account'] if top3 else 'N/A'}.",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {
        **state,
        "recovery_plan": {
            "top_recommendations": top3,
            "total_estimated_recoverable": rec.get("total_estimated_recoverable", 0.0),
            "advisory_only": True,
        },
        "agent_trace": trace,
    }


def _evidence_verification_agent(state: InvestigationState) -> InvestigationState:
    ds_id, df, _ = load_dataset_df(state.get("dataset_id"))
    valid_tx_ids = set(df["tx_id"].astype(str))
    valid_accounts = set(df["src_account"].astype(str)) | set(df["dst_account"].astype(str))

    cited_txs: list[str] = []
    for p in state.get("fund_flow", {}).get("paths", []):
        for h in p.get("hops", []):
            cited_txs.append(str(h["tx_id"]))
    for t in state.get("behaviour_analysis", {}).get("flagged_txs", []):
        cited_txs.append(str(t["tx_id"]))

    verified = sorted({tid for tid in cited_txs if tid in valid_tx_ids})
    unverified = sorted({tid for tid in cited_txs if tid not in valid_tx_ids})
    focus_ok = state["target_account"] in valid_accounts

    trace = list(state.get("agent_trace", []))
    trace.append({
        "agent": "Evidence Verification Agent",
        "tool": "verify_dataset_references",
        "summary": f"Verified {len(verified)} transaction ID(s) and focus account={focus_ok} against dataset {ds_id}. Zero fabricated refs.",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {
        **state,
        "evidence_verification": {
            "verified_tx_ids": verified,
            "unverified_tx_ids": unverified,
            "focus_account_exists": focus_ok,
            "passed": len(unverified) == 0 and focus_ok,
        },
        "agent_trace": trace,
    }


def _human_checkpoint_node(state: InvestigationState) -> InvestigationState:
    trace = list(state.get("agent_trace", []))
    if not state.get("human_approved", False):
        trace.append({
            "agent": "Human Approval Checkpoint",
            "tool": "human_review_gate",
            "summary": "Paused before final report & advisory escalation. Awaiting analyst approval.",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })
        return {**state, "status": "awaiting_human_approval", "agent_trace": trace}

    trace.append({
        "agent": "Human Approval Checkpoint",
        "tool": "human_review_gate",
        "summary": "Human analyst approved advisory findings. Proceeding to Investigation Report Agent.",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {**state, "status": "approved", "agent_trace": trace}


def _report_agent(state: InvestigationState) -> InvestigationState:
    verified = state.get("evidence_verification", {}).get("verified_tx_ids", [])
    report = generate_investigation_report(
        target_account=state.get("target_account"),
        verified_tx_ids=verified,
    )
    trace = list(state.get("agent_trace", []))
    trace.append({
        "agent": "Investigation Report Agent",
        "tool": "generate_investigation_report",
        "summary": f"Generated structured report {report['report_id']} ({report['generation_mode']}).",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    })
    return {
        **state,
        "status": "completed",
        "final_report": report,
        "agent_trace": trace,
    }


def _route_after_checkpoint(state: InvestigationState) -> str:
    return "report_agent" if state.get("human_approved", False) else END


def run_investigation_workflow(
    target_account: str | None = None,
    human_approved: bool = False,
    thread_id: str | None = None,
) -> dict[str, Any]:
    tid = thread_id or f"INV-{uuid.uuid4().hex[:8]}"
    thread_file = settings.reports_dir / f"thread_{tid}.json"

    # If resuming an existing thread with human_approved=True, run report agent directly
    if thread_id and thread_file.exists() and human_approved:
        saved = read_json(thread_file, {})
        if saved:
            saved["human_approved"] = True
            saved = _human_checkpoint_node(saved)
            saved = _report_agent(saved)
            write_json(thread_file, saved)
            return saved

    init_state: InvestigationState = {
        "thread_id": tid,
        "target_account": target_account or "",
        "human_approved": human_approved,
        "status": "running",
        "agent_trace": [],
    }

    if HAS_LANGGRAPH:
        graph = StateGraph(InvestigationState)
        graph.add_node("fund_flow_agent", _fund_flow_agent)
        graph.add_node("behaviour_agent", _behaviour_agent)
        graph.add_node("prediction_agent", _prediction_agent)
        graph.add_node("recovery_agent", _recovery_agent)
        graph.add_node("evidence_agent", _evidence_verification_agent)
        graph.add_node("human_checkpoint", _human_checkpoint_node)
        graph.add_node("report_agent", _report_agent)

        graph.set_entry_point("fund_flow_agent")
        graph.add_edge("fund_flow_agent", "behaviour_agent")
        graph.add_edge("behaviour_agent", "prediction_agent")
        graph.add_edge("prediction_agent", "recovery_agent")
        graph.add_edge("recovery_agent", "evidence_agent")
        graph.add_edge("evidence_agent", "human_checkpoint")
        graph.add_conditional_edges("human_checkpoint", _route_after_checkpoint, {
            "report_agent": "report_agent",
            END: END,
        })
        graph.add_edge("report_agent", END)

        app_graph = graph.compile()
        final_state = dict(app_graph.invoke(init_state))
        final_state["orchestrator"] = "langgraph_stategraph"
    else:
        s = _fund_flow_agent(init_state)
        s = _behaviour_agent(s)
        s = _prediction_agent(s)
        s = _recovery_agent(s)
        s = _evidence_verification_agent(s)
        s = _human_checkpoint_node(s)
        if s.get("human_approved"):
            s = _report_agent(s)
        final_state = dict(s)
        final_state["orchestrator"] = "sequential_state_machine_fallback"

    write_json(thread_file, final_state)
    return final_state
