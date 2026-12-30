from fastapi import APIRouter
from pydantic import BaseModel
from app.agents.investigation_graph import run_investigation_workflow

router = APIRouter(prefix="/api/agents", tags=["agents"])


class InvestigateRequest(BaseModel):
    target_account: str | None = None
    human_approved: bool = False
    thread_id: str | None = None


@router.post("/investigate")
def investigate(req: InvestigateRequest):
    return run_investigation_workflow(
        target_account=req.target_account,
        human_approved=req.human_approved,
        thread_id=req.thread_id,
    )
