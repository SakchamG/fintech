from fastapi import APIRouter
from pydantic import BaseModel
from app.services.graph_service import analyze_graph, investigate_fund_flow

router = APIRouter(prefix="/api/graph", tags=["graph"])


class GraphAnalyzeRequest(BaseModel):
    dataset_id: str | None = None
    focus_account: str | None = None
    max_hops: int = 3


class InvestigateFlowRequest(BaseModel):
    dataset_id: str | None = None
    tx_id: str | None = None
    account: str | None = None


@router.post("/analyze")
def run_graph_analysis(req: GraphAnalyzeRequest):
    return analyze_graph(
        dataset_id=req.dataset_id,
        focus_account=req.focus_account,
        max_hops=max(1, min(req.max_hops, 5)),
    )


@router.post("/investigate-flow")
def run_investigate_flow(req: InvestigateFlowRequest):
    return investigate_fund_flow(
        dataset_id=req.dataset_id,
        tx_id=req.tx_id,
        account=req.account,
    )
