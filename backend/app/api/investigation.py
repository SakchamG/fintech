from typing import Any
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from app.services.gemini_explainer_service import answer_investigation_question, explain_transaction_step
from app.services.live_investigation_service import (
    discover_risky_accounts,
    get_live_investigation_workspace,
)

router = APIRouter(prefix="/api/investigation", tags=["investigation"])


class WorkspaceRequest(BaseModel):
    account: str | None = None
    dataset_id: str | None = None
    max_hops: int = 2


class ExplainStepRequest(BaseModel):
    tx_id: str
    src_account: str
    dst_account: str
    amount: float
    risk_score: float
    supervised: dict[str, Any] = {}
    isolation_forest: dict[str, Any] = {}
    lstm: dict[str, Any] = {}
    graph: dict[str, Any] = {}


class AskRequest(BaseModel):
    question: str
    context: dict[str, Any] = {}


@router.get("/risky-accounts")
def risky_accounts(dataset_id: str | None = None):
    return discover_risky_accounts(dataset_id=dataset_id)


@router.post("/workspace")
def live_workspace(req: WorkspaceRequest):
    return get_live_investigation_workspace(
        account=req.account,
        dataset_id=req.dataset_id,
        max_hops=max(1, min(req.max_hops, 3)),
    )


@router.post("/explain-step")
def explain_step(req: ExplainStepRequest):
    return explain_transaction_step(req.model_dump())


@router.post("/ask")
def ask_recoverai(req: AskRequest):
    if not req.question.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty")
    return answer_investigation_question(req.question, req.context)
