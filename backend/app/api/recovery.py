from fastapi import APIRouter
from pydantic import BaseModel
from app.services.recovery_service import prioritize_recovery, run_recovery_simulation

router = APIRouter(tags=["recovery"])


class RecoveryRequest(BaseModel):
    dataset_id: str | None = None


class SimulationRequest(BaseModel):
    initial_fraud_amount: float = 100000.0
    num_mules: int = 5
    dissipation_half_life_hours: float = 4.5
    timely_delay_hours: float = 1.5
    delayed_delay_hours: float = 8.0
    strategy: str = "hybrid_priority_freeze"
    seed: int = 42


@router.post("/api/recovery/prioritize")
def get_recovery_priority(req: RecoveryRequest):
    return prioritize_recovery(req.dataset_id)


@router.post("/api/simulator/run")
def run_sim(req: SimulationRequest):
    return run_recovery_simulation(
        initial_fraud_amount=max(1000.0, req.initial_fraud_amount),
        num_mules=max(2, min(req.num_mules, 20)),
        dissipation_half_life_hours=max(0.5, req.dissipation_half_life_hours),
        timely_delay_hours=max(0.1, req.timely_delay_hours),
        delayed_delay_hours=max(0.5, req.delayed_delay_hours),
        strategy=req.strategy,
        seed=req.seed,
    )
