from fastapi import APIRouter
from pydantic import BaseModel
from app.services.predictive_service import run_predictive_analysis

router = APIRouter(prefix="/api/predictive", tags=["predictive"])


class PredictiveRequest(BaseModel):
    dataset_id: str | None = None


@router.post("/analyze")
def analyze_predictive(req: PredictiveRequest):
    return run_predictive_analysis(req.dataset_id)
