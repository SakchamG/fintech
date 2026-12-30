from fastapi import APIRouter
from pydantic import BaseModel
from app.services.ml_service import get_latest_ml_summary, train_and_evaluate

router = APIRouter(prefix="/api/ml", tags=["ml"])


class TrainRequest(BaseModel):
    dataset_id: str | None = None


@router.post("/train")
def train_models(req: TrainRequest):
    return train_and_evaluate(req.dataset_id)


@router.get("/summary")
def ml_summary():
    return get_latest_ml_summary()
