import json
from typing import Any
from pydantic import BaseModel

from app.core.config import settings

try:
    from google import genai  # type: ignore
    HAS_GENAI = True
except Exception:
    HAS_GENAI = False


class StepExplanationSchema(BaseModel):
    simple_summary: str
    xgboost_rf_explanation: str
    isolation_forest_explanation: str
    lstm_explanation: str
    graph_explanation: str
    evidence_ids: list[str]


def _demo_explain_step(payload: dict[str, Any]) -> dict[str, Any]:
    tx_id = str(payload.get("tx_id", "UNKNOWN"))
    src = str(payload.get("src_account", "UNKNOWN"))
    dst = str(payload.get("dst_account", "UNKNOWN"))
    amt = float(payload.get("amount", 0.0))
    sup = payload.get("supervised", {})
    iso = payload.get("isolation_forest", {})
    lstm = payload.get("lstm", {})
    graph = payload.get("graph", {})

    xgb_p = float(sup.get("xgb_prob", 0.0))
    rf_p = float(sup.get("rf_prob", 0.0))
    iso_s = float(iso.get("anomaly_score", 0.0))
    top_shap = sup.get("shap_contributions", [])[:2]
    shap_txt = ", ".join(f"{s['feature']} ({s['value']})" for s in top_shap) or "transaction features"

    is_susp = float(payload.get("risk_score", 0.0)) >= 55.0 or sup.get("classification") == "Fraud"
    simple = (
        f"{src} sent ${amt:,.2f} to {dst} (Transaction {tx_id}). "
        + (
            f"RecoverAI flagged this as suspicious (Risk {payload.get('risk_score', 0)}/100): {sup.get('explanation', 'Unusual transfer pattern detected.')}"
            if is_susp
            else "RecoverAI assessed this transfer as normal based on historical account patterns."
        )
    )

    xgb_txt = (
        f"XGBoost estimated a {xgb_p * 100:.1f}% fraud probability and Random Forest estimated {rf_p * 100:.1f}% "
        f"({sup.get('classification', 'Normal')}). Key drivers: {shap_txt}."
    )
    iso_txt = (
        f"Isolation Forest scored this transfer at {iso_s:.3f} ({iso.get('classification', 'Normal')}). "
        f"{iso.get('explanation', '')}"
    )
    lstm_txt = (
        str(lstm.get("explanation"))
        if lstm.get("available")
        else "LSTM sequential analysis is unavailable for this account because there are not enough prior sequential transfers."
    )
    graph_txt = str(
        graph.get(
            "explanation",
            f"Account {src} has {graph.get('in_degree', 0)} incoming and {graph.get('out_degree', 0)} outgoing connections.",
        )
    )
    if graph.get("fan_out_detected"):
        graph_txt += " Fan-out splitting pattern detected (funds divided across multiple receivers)."
    if graph.get("fan_in_detected"):
        graph_txt += " Fan-in consolidation pattern detected (multiple sources converging)."

    return {
        "simple_summary": simple,
        "xgboost_rf_explanation": xgb_txt,
        "isolation_forest_explanation": iso_txt,
        "lstm_explanation": lstm_txt,
        "graph_explanation": graph_txt,
        "evidence_ids": [tx_id, src, dst],
        "mode": "demo_mode_grounded",
    }


def explain_transaction_step(payload: dict[str, Any]) -> dict[str, Any]:
    if settings.is_live_gemini and HAS_GENAI:
        try:
            client = genai.Client(api_key=settings.gemini_api_key)
            prompt = (
                "You are RecoverAI's AI Investigation Explainer. Explain this single transaction and its 4 model outputs "
                "in simple, clear English for a non-technical investigator. Use ONLY the verified JSON data below. "
                "Never invent amounts, accounts, or model scores. If LSTM is unavailable, explicitly say so.\n\n"
                f"DATA:\n{json.dumps(payload, indent=2)}"
            )
            resp = client.models.generate_content(
                model=settings.gemini_model,
                contents=prompt,
                config={
                    "response_mime_type": "application/json",
                    "response_schema": StepExplanationSchema,
                },
            )
            parsed = json.loads(resp.text)
            parsed["mode"] = f"live_gemini_{settings.gemini_model}"
            return parsed
        except Exception:
            out = _demo_explain_step(payload)
            out["mode"] = "demo_mode_fallback"
            return out

    return _demo_explain_step(payload)


def _demo_answer_question(question: str, context: dict[str, Any]) -> dict[str, Any]:
    q = question.lower()
    acct = context.get("focus_account", "Unknown")
    tx = context.get("current_tx") or {}
    acct_intel = context.get("account_intel", {})
    graph = acct_intel.get("graph", {})
    lstm = acct_intel.get("lstm", {})
    history = acct_intel.get("history", [])

    if "where" in q or "trail" in q or "path" in q or "go" in q:
        paths = graph.get("multi_hop_paths", [])
        if not paths:
            ans = f"Based on the current dataset, account {acct} has {graph.get('in_degree', 0)} incoming and {graph.get('out_degree', 0)} outgoing transfers, with no deeper multi-hop outgoing chain recorded."
        else:
            p0 = paths[0]
            hops = " -> ".join(f"{h['from']} -> {h['to']} (${h['amount']:,.2f}, {h['tx_id']})" for h in p0.get("hops", []))
            ans = f"Reconstructed money trail from {acct}: {hops}. Total observed flow in this path: ${p0.get('total_flow', 0):,.2f}."
    elif "anomaly" in q or "isolation" in q:
        iso = tx.get("isolation_forest", {})
        ans = (
            f"For transaction {tx.get('tx_id', 'N/A')}, Isolation Forest produced an anomaly score of "
            f"{iso.get('anomaly_score', 0):.3f} ({iso.get('classification', 'Normal')}). {iso.get('explanation', '')}"
        )
    elif "xgboost" in q or "flag" in q or "why" in q or "risky" in q:
        sup = tx.get("supervised", {})
        reasons = "; ".join(r["reason"] for r in tx.get("reasons", []))
        ans = (
            f"Account {acct} / Transaction {tx.get('tx_id', 'N/A')} ($ {tx.get('amount', 0):,.2f}) was scored at "
            f"{tx.get('risk_score', 0)}/100 (XGBoost: {float(sup.get('xgb_prob', 0)) * 100:.1f}%, "
            f"Random Forest: {float(sup.get('rf_prob', 0)) * 100:.1f}%). Evidence: {reasons or 'See SHAP drivers.'}"
        )
    elif "lstm" in q or "sequence" in q:
        ans = str(lstm.get("explanation", "LSTM sequence data is unavailable for this account."))
    else:
        total_out = sum(float(h.get("amount", 0)) for h in history if h.get("direction") == "OUT")
        total_in = sum(float(h.get("amount", 0)) for h in history if h.get("direction") == "IN")
        ans = (
            f"Account {acct} has {len(history)} recorded transfer(s) in this dataset (observed inflow: ${total_in:,.2f}, "
            f"observed outflow: ${total_out:,.2f}). Current selected transaction {tx.get('tx_id', 'N/A')} has risk score "
            f"{tx.get('risk_score', 0)}/100 ({tx.get('classification', 'N/A')})."
        )

    return {
        "question": question,
        "answer": ans,
        "evidence_tx_id": tx.get("tx_id"),
        "focus_account": acct,
        "mode": "demo_mode_grounded",
    }


def answer_investigation_question(question: str, context: dict[str, Any]) -> dict[str, Any]:
    if settings.is_live_gemini and HAS_GENAI:
        try:
            client = genai.Client(api_key=settings.gemini_api_key)
            prompt = (
                "You are Ask RecoverAI, a financial fraud investigation assistant. Answer the investigator's question "
                "in simple, clear English using ONLY the verified evidence JSON below. Cite exact transaction IDs and "
                "account IDs. Never invent transactions, amounts, or scores. If requested info is missing, say so explicitly.\n\n"
                f"QUESTION: {question}\n\n"
                f"VERIFIED_CONTEXT:\n{json.dumps(context, indent=2)}"
            )
            resp = client.models.generate_content(model=settings.gemini_model, contents=prompt)
            return {
                "question": question,
                "answer": resp.text.strip(),
                "evidence_tx_id": (context.get("current_tx") or {}).get("tx_id"),
                "focus_account": context.get("focus_account"),
                "mode": f"live_gemini_{settings.gemini_model}",
            }
        except Exception:
            out = _demo_answer_question(question, context)
            out["mode"] = "demo_mode_fallback"
            return out

    return _demo_answer_question(question, context)
