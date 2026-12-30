from datetime import datetime, timezone
import json
from typing import Any
from pydantic import BaseModel

from app.core.config import settings
from app.core.storage import read_json, write_json
from app.services.dataset_service import load_dataset_df
from app.services.graph_service import analyze_graph
from app.services.ml_service import get_latest_ml_summary
from app.services.predictive_service import run_predictive_analysis
from app.services.recovery_service import prioritize_recovery

try:
    from google import genai  # type: ignore
    HAS_GENAI = True
except Exception:
    HAS_GENAI = False


class StructuredInvestigationReport(BaseModel):
    title: str
    executive_summary: str
    account_relationship_summary: str
    evidence_based_explanations: list[str]
    recovery_priority_explanations: list[str]
    recommended_human_actions: list[str]
    confidence_and_limitations: list[str]


def _build_evidence_bundle(target_account: str | None = None) -> dict[str, Any]:
    ds_id, df, meta = load_dataset_df()
    ml = get_latest_ml_summary()
    graph = analyze_graph(ds_id, focus_account=target_account, max_hops=3)
    focus = graph["focus_account"]
    pred = run_predictive_analysis(ds_id)
    rec = prioritize_recovery(ds_id)

    acct_txs = df[(df["src_account"] == focus) | (df["dst_account"] == focus)].head(12)
    tx_evidence = [
        {
            "tx_id": str(r["tx_id"]),
            "step": int(r["step"]),
            "type": str(r["tx_type"]),
            "amount": round(float(r["amount"]), 2),
            "src": str(r["src_account"]),
            "dst": str(r["dst_account"]),
            "is_fraud": int(r["is_fraud"]),
        }
        for _, r in acct_txs.iterrows()
    ]

    top_recovery = rec.get("ranked_accounts", [])[:5]
    top_pred = [p for p in pred.get("predictions", []) if p["account"] == focus][:1] or pred.get("predictions", [])[:3]

    return {
        "dataset_id": ds_id,
        "schema_type": meta.get("schema_type", "unknown"),
        "focus_account": focus,
        "observed_transactions": tx_evidence,
        "ml_metrics": ml.get("metrics", {}),
        "top_shap_drivers": ml.get("shap_importance", [])[:5],
        "graph_motifs": {
            "fan_out_count": len(graph.get("motifs", {}).get("fan_out", [])),
            "fan_in_count": len(graph.get("motifs", {}).get("fan_in", [])),
            "sample_paths": graph.get("chronological_paths", [])[:3],
        },
        "predictive_estimates": top_pred,
        "recovery_priorities": top_recovery,
    }


def _generate_demo_report(bundle: dict[str, Any]) -> dict[str, Any]:
    focus = bundle["focus_account"]
    txs = bundle["observed_transactions"]
    tx_refs = ", ".join(t["tx_id"] for t in txs[:4]) or "N/A"
    total_obs = sum(t["amount"] for t in txs)
    xgb_f1 = bundle["ml_metrics"].get("xgboost", {}).get("f1", 0.0)
    shap_top = ", ".join(f"{s['feature']} ({s['normalized_importance']:.2f})" for s in bundle["top_shap_drivers"][:3])
    rec_top = bundle["recovery_priorities"][:3]
    pred_top = bundle["predictive_estimates"][0] if bundle["predictive_estimates"] else {}

    rec_lines = [
        f"[MODEL:RecoveryRank] {r['account']} scored {r['priority_score']}/100 ({r['tier']}) — "
        f"Observed net balance: ${r['observed_net_balance']:,.2f}; Estimated recoverable: ${r['estimated_recoverable_amount']:,.2f}. "
        f"Rationale: {r['rationale']}"
        for r in rec_top
    ]

    return {
        "title": f"RecoverAI Investigation Report — Focus Account {focus}",
        "executive_summary": (
            f"[OBS] Investigation of dataset '{bundle['dataset_id']}' ({bundle['schema_type']} synthetic schema) "
            f"centred on account {focus} across {len(txs)} observed transactions totalling ${total_obs:,.2f} (refs: {tx_refs}). "
            f"[MODEL:XGBoost] Achieved test F1={xgb_f1:.3f} under chronological split. "
            f"[ADVISORY] Human compliance review is required before any hold or recall action."
        ),
        "account_relationship_summary": (
            f"[GRAPH] NetworkX temporal analysis around {focus} detected {bundle['graph_motifs']['fan_out_count']} fan-out "
            f"splitting hub(s) and {bundle['graph_motifs']['fan_in_count']} fan-in consolidation node(s), "
            f"with {len(bundle['graph_motifs']['sample_paths'])} reconstructed chronological multi-hop path(s)."
        ),
        "evidence_based_explanations": [
            f"[OBS] Verified transaction references: {tx_refs}.",
            f"[MODEL:SHAP] Primary behavioural risk drivers: {shap_top or 'N/A'}.",
            (
                f"[MODEL:PredictiveAI] Estimated dissipation probability for {pred_top.get('account', focus)} is "
                f"{pred_top.get('dissipation_probability', 0.0):.2f} (95% band {pred_top.get('confidence_band', [0, 1])}), "
                f"with estimated next outflow ${pred_top.get('estimated_next_outflow', 0.0):,.2f}."
                if pred_top
                else "[MODEL:PredictiveAI] Insufficient sequence history for next-step outflow estimate."
            ),
        ],
        "recovery_priority_explanations": rec_lines or ["No high-priority recovery accounts met the risk threshold."],
        "recommended_human_actions": [
            f"Review and verify observed transactions ({tx_refs}) in core banking ledger before placing an advisory hold.",
            "Escalate top-ranked CRITICAL/HIGH accounts to Fraud Operations for manual freeze/recall authorization.",
            "Preserve full audit trail and run Recovery Simulator scenarios to benchmark intervention timing.",
        ],
        "confidence_and_limitations": [
            "All dataset records in PaySim/AMLSim are synthetic benchmarks; production deployment requires live core-banking validation.",
            "Estimated recoverable amounts and dissipation probabilities carry model uncertainty and are not guaranteed outcomes.",
            "Generated in offline Demo Mode (deterministic evidence-grounded template; set GEMINI_API_KEY and DEMO_MODE=false for live Gemini synthesis).",
        ],
    }


def generate_investigation_report(
    target_account: str | None = None,
    verified_tx_ids: list[str] | None = None,
) -> dict[str, Any]:
    bundle = _build_evidence_bundle(target_account)
    generation_mode = "demo_mode_grounded"

    if settings.is_live_gemini and HAS_GENAI:
        try:
            client = genai.Client(api_key=settings.gemini_api_key)
            prompt = (
                "You are a senior financial crime investigator. Produce a structured JSON investigation report "
                "using ONLY the verified evidence bundle below. Never invent transaction IDs, account names, or policy rules. "
                "Clearly distinguish [OBS] observed amounts, [MODEL] estimated predictions, and [SIM] synthetic data.\n\n"
                f"EVIDENCE_BUNDLE:\n{json.dumps(bundle, indent=2)}"
            )
            resp = client.models.generate_content(
                model=settings.gemini_model,
                contents=prompt,
                config={
                    "response_mime_type": "application/json",
                    "response_schema": StructuredInvestigationReport,
                },
            )
            structured = json.loads(resp.text)
            generation_mode = f"live_gemini_{settings.gemini_model}"
        except Exception:
            structured = _generate_demo_report(bundle)
            generation_mode = "demo_mode_fallback_on_gemini_error"
    else:
        structured = _generate_demo_report(bundle)

    report_id = f"RPT-{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}"
    full_report = {
        "report_id": report_id,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "generation_mode": generation_mode,
        "focus_account": bundle["focus_account"],
        "dataset_id": bundle["dataset_id"],
        "verified_tx_ids": verified_tx_ids or [t["tx_id"] for t in bundle["observed_transactions"]],
        "report": structured,
        "evidence_bundle": bundle,
    }
    write_json(settings.reports_dir / f"{report_id}.json", full_report)
    return full_report


def list_reports() -> list[dict[str, Any]]:
    settings.ensure_directories()
    reports: list[dict[str, Any]] = []
    for p in sorted(settings.reports_dir.glob("RPT-*.json"), reverse=True):
        data = read_json(p)
        if data:
            reports.append(data)
    return reports
