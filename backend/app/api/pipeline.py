from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from app.services.pipeline_service import get_money_flow_simulation, trace_12_stage_pipeline

router = APIRouter(tags=["pipeline"])


class PipelineTraceRequest(BaseModel):
    tx_id: str | None = None
    mode: str = "demo_inr"


@router.get("/api/simulation/money-flow")
def money_flow_simulation(mode: str = "demo_inr", account: str | None = None):
    if mode not in {"demo_inr", "dataset"}:
        raise HTTPException(status_code=400, detail="mode must be 'demo_inr' or 'dataset'")
    return get_money_flow_simulation(mode=mode, account=account)


@router.post("/api/pipeline/trace-transaction")
def trace_pipeline(req: PipelineTraceRequest):
    try:
        return trace_12_stage_pipeline(tx_id=req.tx_id, mode=req.mode)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
