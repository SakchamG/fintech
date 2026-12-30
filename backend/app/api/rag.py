from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel

from app.services.rag_service import ingest_rag_file, list_rag_documents, query_rag, seed_default_documents

router = APIRouter(prefix="/api/rag", tags=["rag"])


class RagQueryRequest(BaseModel):
    query: str
    top_k: int = 4


@router.get("/documents")
def get_documents():
    return list_rag_documents()


@router.post("/seed")
def seed_documents():
    return seed_default_documents()


@router.post("/upload")
async def upload_document(file: UploadFile = File(...)):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")
    ext = file.filename.lower().rsplit(".", 1)[-1] if "." in file.filename else ""
    if ext not in {"txt", "md", "pdf", "json"}:
        raise HTTPException(status_code=400, detail="Supported formats: .txt, .md, .pdf, .json")
    content = await file.read()
    return ingest_rag_file(file.filename, content)


@router.post("/query")
def query_documents(req: RagQueryRequest):
    if not req.query.strip():
        raise HTTPException(status_code=400, detail="Query cannot be empty")
    return query_rag(req.query, top_k=max(1, min(req.top_k, 10)))
