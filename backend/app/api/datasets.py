import io
import pandas as pd
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from app.services.dataset_service import (
    delete_dataset,
    generate_synthetic_dataset,
    get_active_dataset_id,
    ingest_dataframe,
    list_datasets,
    set_active_dataset,
)

router = APIRouter(prefix="/api/datasets", tags=["datasets"])


class SampleDatasetRequest(BaseModel):
    schema_type: str = "paysim"
    num_rows: int = 800


@router.get("")
def get_datasets():
    return {
        "datasets": list_datasets(),
        "active_dataset": get_active_dataset_id(),
    }


@router.post("/sample")
def create_sample_dataset(req: SampleDatasetRequest):
    if req.schema_type not in {"paysim", "amlsim"}:
        raise HTTPException(status_code=400, detail="schema_type must be 'paysim' or 'amlsim'")
    rows = max(200, min(req.num_rows, 5000))
    return generate_synthetic_dataset(schema_type=req.schema_type, num_rows=rows)


@router.post("/upload")
async def upload_dataset(
    file: UploadFile = File(...),
    schema_hint: str | None = Form(default=None),
):
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only CSV files are supported.")
    raw_bytes = await file.read()
    try:
        df = pd.read_csv(io.BytesIO(raw_bytes))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to parse CSV: {exc}") from exc
    if df.empty:
        raise HTTPException(status_code=400, detail="Uploaded CSV is empty.")
    return ingest_dataframe(df, file.filename, schema_hint=schema_hint, raw_bytes=raw_bytes)


@router.post("/{dataset_id}/activate")
def activate_dataset(dataset_id: str):
    datasets = {d["dataset_id"] for d in list_datasets()}
    if dataset_id not in datasets:
        raise HTTPException(status_code=404, detail="Dataset not found")
    set_active_dataset(dataset_id)
    return {"active_dataset": dataset_id}


@router.delete("/{dataset_id}")
def remove_dataset(dataset_id: str):
    if not delete_dataset(dataset_id):
        raise HTTPException(status_code=404, detail="Dataset not found")
    return {"deleted": dataset_id, "active_dataset": get_active_dataset_id()}
