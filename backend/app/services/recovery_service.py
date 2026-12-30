from datetime import datetime, timezone
from typing import Any
import numpy as np
import pandas as pd

from app.core.config import settings
from app.core.storage import read_csv, read_json, write_json
from app.services.dataset_service import load_dataset_df


def prioritize_recovery(dataset_id: str | None = None) -> dict[str, Any]:
    ds_id, df, _ = load_dataset_df(dataset_id)

    scored_path = settings.models_dir / f"scored_{ds_id}.csv"
    if scored_path.exists():
        scored_df = read_csv(scored_path)
    else:
        scored_df = df.copy()
        scored_df["ensemble_risk"] = np.where(scored_df["is_fraud"] == 1, 0.88, 0.08)

    pred_data = read_json(settings.models_dir / "latest_predictive.json", {})
    pred_map = {p["account"]: p for p in pred_data.get("predictions", [])}

    inflow = scored_df.groupby("dst_account").agg(
        observed_inflow=("amount", "sum"),
        in_txs=("tx_id", "count"),
        max_in_risk=("ensemble_risk", "max"),
        fraud_in_hits=("is_fraud", "sum"),
        last_in_step=("step", "max"),
    )
    outflow = scored_df.groupby("src_account").agg(
        observed_outflow=("amount", "sum"),
        out_txs=("tx_id", "count"),
        max_out_risk=("ensemble_risk", "max"),
        fraud_out_hits=("is_fraud", "sum"),
        last_out_step=("step", "max"),
        cash_out_count=("tx_type", lambda s: int((s == "CASH_OUT").sum())),
    )

    all_accts = sorted(set(inflow.index) | set(outflow.index))
    rows: list[dict[str, Any]] = []
    max_net = 1.0
    raw_records = []
    for acct in all_accts:
        in_row = inflow.loc[acct] if acct in inflow.index else None
        out_row = outflow.loc[acct] if acct in outflow.index else None

        obs_in = float(in_row["observed_inflow"]) if in_row is not None else 0.0
        obs_out = float(out_row["observed_outflow"]) if out_row is not None else 0.0
        obs_net = max(0.0, obs_in - obs_out)

        fraud_hits = int(in_row["fraud_in_hits"] if in_row is not None else 0) + int(
            out_row["fraud_out_hits"] if out_row is not None else 0
        )
        ml_risk = max(
            float(in_row["max_in_risk"]) if in_row is not None else 0.0,
            float(out_row["max_out_risk"]) if out_row is not None else 0.0,
        )
        if fraud_hits == 0 and ml_risk < 0.35:
            continue

        max_net = max(max_net, obs_net, obs_in * 0.25)
        raw_records.append((acct, obs_in, obs_out, obs_net, fraud_hits, ml_risk, in_row, out_row))

    for acct, obs_in, obs_out, obs_net, fraud_hits, ml_risk, in_row, out_row in raw_records:
        pred_info = pred_map.get(acct, {})
        dissip_prob = float(pred_info.get("dissipation_probability", min(0.95, ml_risk * 0.9)))
        cash_outs = int(out_row["cash_out_count"]) if out_row is not None else 0
        in_txs = int(in_row["in_txs"]) if in_row is not None else 0
        out_txs = int(out_row["out_txs"]) if out_row is not None else 0

        # Estimated recoverable amount: observed net balance discounted by dissipation risk
        est_recoverable = round(obs_net * (1.0 - 0.45 * dissip_prob), 2)
        recoverability_score = float(np.clip(est_recoverable / max_net, 0.0, 1.0))
        movement_risk = float(np.clip(0.65 * dissip_prob + 0.2 * min(1.0, cash_outs / 3.0) + 0.15 * min(1.0, out_txs / 5.0), 0.0, 1.0))
        evidence_strength = float(np.clip(0.55 * ml_risk + 0.35 * min(1.0, fraud_hits / 3.0) + 0.10 * min(1.0, (in_txs + out_txs) / 6.0), 0.0, 1.0))

        priority_score = round(100.0 * (0.40 * recoverability_score + 0.35 * movement_risk + 0.25 * evidence_strength), 2)

        reasons: list[str] = []
        if obs_net > 1000:
            reasons.append(f"Observed net trapped balance of ${obs_net:,.2f} (inflow ${obs_in:,.2f} minus outflow ${obs_out:,.2f}).")
        if movement_risk >= 0.6:
            reasons.append(f"High dissipation urgency ({movement_risk:.2f}) due to rapid outflow/cash-out proximity.")
        if evidence_strength >= 0.6:
            reasons.append(f"Strong evidence ({fraud_hits} flagged txs, max ML risk {ml_risk:.2f}).")
        if not reasons:
            reasons.append(f"Elevated ML risk ({ml_risk:.2f}) with ${obs_in:,.2f} observed inflow.")

        rows.append({
            "account": acct,
            "priority_score": priority_score,
            "tier": "CRITICAL" if priority_score >= 65 else ("HIGH" if priority_score >= 45 else "MEDIUM"),
            "observed_inflow": round(obs_in, 2),
            "observed_outflow": round(obs_out, 2),
            "observed_net_balance": round(obs_net, 2),
            "estimated_recoverable_amount": est_recoverable,
            "recoverability_score": round(recoverability_score, 4),
            "movement_risk": round(movement_risk, 4),
            "evidence_strength": round(evidence_strength, 4),
            "fraud_tx_hits": fraud_hits,
            "ml_max_risk": round(ml_risk, 4),
            "rationale": " ".join(reasons),
            "amount_labels": {
                "observed_inflow": "OBSERVED",
                "observed_outflow": "OBSERVED",
                "observed_net_balance": "OBSERVED",
                "estimated_recoverable_amount": "ESTIMATED",
            },
        })

    rows.sort(key=lambda r: r["priority_score"], reverse=True)
    result = {
        "dataset_id": ds_id,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "formula": "priority_score = 100 * (0.40 * recoverability + 0.35 * movement_risk + 0.25 * evidence_strength)",
        "total_ranked_accounts": len(rows),
        "total_observed_net_at_risk": round(sum(r["observed_net_balance"] for r in rows), 2),
        "total_estimated_recoverable": round(sum(r["estimated_recoverable_amount"] for r in rows), 2),
        "ranked_accounts": rows[:30],
        "advisory_notice": "RecoverAI provides advisory prioritisation only; human analyst approval is required before any freeze or hold action.",
    }
    write_json(settings.models_dir / "latest_recovery_priority.json", result)
    return result


def run_recovery_simulation(
    initial_fraud_amount: float = 100000.0,
    num_mules: int = 5,
    dissipation_half_life_hours: float = 4.5,
    timely_delay_hours: float = 1.5,
    delayed_delay_hours: float = 8.0,
    strategy: str = "hybrid_priority_freeze",
    seed: int = 42,
) -> dict[str, Any]:
    rng = np.random.default_rng(seed)

    # Generate synthetic multi-account scenario
    mule_shares = rng.dirichlet(np.ones(num_mules))
    mule_accounts = [
        {
            "account": f"SYN_MULE_{i+1:02d}",
            "allocated_amount": round(float(initial_fraud_amount * s), 2),
            "velocity_factor": round(float(rng.uniform(0.7, 1.4)), 2),
        }
        for i, s in enumerate(mule_shares)
    ]

    strategy_efficiency = {
        "freeze_hub_first": 0.92,
        "hybrid_priority_freeze": 0.88,
        "freeze_high_velocity_mules": 0.78,
        "freeze_exit_nodes": 0.68,
    }.get(strategy, 0.80)

    def _simulate_at_delay(delay_h: float, eff: float) -> float:
        # Exponential decay of recoverable funds over time
        preserved = 0.0
        for m in mule_accounts:
            decay = np.exp(-np.log(2.0) * (delay_h * m["velocity_factor"]) / max(0.5, dissipation_half_life_hours))
            preserved += m["allocated_amount"] * decay * eff
        return round(float(preserved), 2)

    timely_preserved = _simulate_at_delay(timely_delay_hours, strategy_efficiency)
    delayed_preserved = _simulate_at_delay(delayed_delay_hours, strategy_efficiency * 0.9)
    no_action_preserved = round(float(initial_fraud_amount * 0.04), 2)

    timeline = []
    for hour in range(0, 25, 2):
        timeline.append({
            "hour": hour,
            "hybrid_priority_freeze": _simulate_at_delay(float(hour), 0.88),
            "freeze_hub_first": _simulate_at_delay(float(hour), 0.92),
            "freeze_exit_nodes": _simulate_at_delay(float(hour), 0.68),
            "no_intervention": round(float(initial_fraud_amount * np.exp(-0.35 * hour)), 2),
        })

    strategies_comparison = [
        {
            "strategy": s_name,
            "timely_preserved": _simulate_at_delay(timely_delay_hours, eff),
            "delayed_preserved": _simulate_at_delay(delayed_delay_hours, eff * 0.9),
            "timely_recovery_rate": round(100.0 * _simulate_at_delay(timely_delay_hours, eff) / initial_fraud_amount, 1),
        }
        for s_name, eff in [
            ("freeze_hub_first", 0.92),
            ("hybrid_priority_freeze", 0.88),
            ("freeze_high_velocity_mules", 0.78),
            ("freeze_exit_nodes", 0.68),
        ]
    ]

    timing_scenarios = [
        {"label": "Immediate (0h)", "delay_hours": 0.0, "simulated_preserved": _simulate_at_delay(0.0, strategy_efficiency)},
        {"label": "After 30 mins (0.5h)", "delay_hours": 0.5, "simulated_preserved": _simulate_at_delay(0.5, strategy_efficiency)},
        {"label": "After 2 hours (2h)", "delay_hours": 2.0, "simulated_preserved": _simulate_at_delay(2.0, strategy_efficiency)},
        {"label": "After 24 hours (24h)", "delay_hours": 24.0, "simulated_preserved": _simulate_at_delay(24.0, strategy_efficiency * 0.85)},
    ]
    for ts in timing_scenarios:
        ts["simulated_preserved_pct"] = round(100.0 * ts["simulated_preserved"] / initial_fraud_amount, 2)

    result = {
        "is_synthetic_simulation": True,
        "seed": seed,
        "parameters": {
            "initial_fraud_amount": initial_fraud_amount,
            "num_mules": num_mules,
            "dissipation_half_life_hours": dissipation_half_life_hours,
            "timely_delay_hours": timely_delay_hours,
            "delayed_delay_hours": delayed_delay_hours,
            "selected_strategy": strategy,
        },
        "outcomes": {
            "timely_simulated_preserved": timely_preserved,
            "timely_preserved_pct": round(100.0 * timely_preserved / initial_fraud_amount, 2),
            "delayed_simulated_preserved": delayed_preserved,
            "delayed_preserved_pct": round(100.0 * delayed_preserved / initial_fraud_amount, 2),
            "no_intervention_preserved": no_action_preserved,
            "timely_advantage_over_delayed": round(timely_preserved - delayed_preserved, 2),
        },
        "timing_scenarios": timing_scenarios,
        "synthetic_mule_breakdown": mule_accounts,
        "timeline_curve": timeline,
        "strategies_comparison": strategies_comparison,
        "disclaimer": "SIMULATED OUTCOME: Generated from synthetic multi-account dissipation model with fixed random seed for reproducibility. Not actual bank recoveries.",
    }
    write_json(settings.models_dir / "latest_simulation.json", result)
    return result
