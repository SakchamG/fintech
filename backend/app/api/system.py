from importlib.util import find_spec
from fastapi import APIRouter
from app.core.config import settings
from app.services.dataset_service import get_active_dataset_id

router = APIRouter(prefix="/api/system", tags=["system"])


def _has_pkg(name: str) -> bool:
    return find_spec(name) is not None


@router.get("/status")
def system_status():
    return {
        "app": "RecoverAI",
        "version": "1.0.0",
        "demo_mode": not settings.is_live_gemini,
        "live_gemini": settings.is_live_gemini,
        "active_dataset": get_active_dataset_id(),
        "capabilities": {
            "xgboost": _has_pkg("xgboost"),
            "sklearn": _has_pkg("sklearn"),
            "shap": _has_pkg("shap"),
            "networkx": _has_pkg("networkx"),
            "torch": _has_pkg("torch"),
            "torch_geometric": _has_pkg("torch_geometric"),
            "faiss": _has_pkg("faiss"),
            "sentence_transformers": _has_pkg("sentence_transformers"),
            "llama_index": _has_pkg("llama_index"),
            "langgraph": _has_pkg("langgraph"),
            "google_genai": _has_pkg("google.genai"),
            "mlflow": _has_pkg("mlflow"),
        },
    }
