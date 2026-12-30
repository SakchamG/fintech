from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.api import agents, datasets, graph, investigation, ml, pipeline, predictive, rag, recovery, reports, system

app = FastAPI(
    title="RecoverAI API",
    description="Predictive Financial Fraud Recovery and Fund-Flow Intelligence Platform",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_origin, "http://127.0.0.1:5173", "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(system.router)
app.include_router(datasets.router)
app.include_router(ml.router)
app.include_router(graph.router)
app.include_router(predictive.router)
app.include_router(recovery.router)
app.include_router(rag.router)
app.include_router(agents.router)
app.include_router(reports.router)
app.include_router(pipeline.router)
app.include_router(investigation.router)


@app.get("/health")
def health():
    return {"status": "ok", "app": "RecoverAI"}
