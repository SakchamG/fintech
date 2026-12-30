from fastapi import APIRouter
from pydantic import BaseModel
from app.services.report_service import generate_investigation_report, list_reports

router = APIRouter(prefix="/api/reports", tags=["reports"])


class GenerateReportRequest(BaseModel):
    target_account: str | None = None


@router.get("")
def get_reports():
    return {"reports": list_reports()}


@router.post("/generate")
def create_report(req: GenerateReportRequest):
    return generate_investigation_report(target_account=req.target_account)
