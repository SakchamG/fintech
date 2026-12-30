import hashlib
from pathlib import Path
from typing import Any
import numpy as np
from pypdf import PdfReader
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from app.core.config import settings
from app.core.storage import read_json, write_json

try:
    import faiss  # type: ignore
    HAS_FAISS = True
except Exception:
    HAS_FAISS = False

try:
    from sentence_transformers import SentenceTransformer  # type: ignore
    HAS_ST = True
except Exception:
    HAS_ST = False


CHUNKS_FILE = settings.faiss_dir / "chunks.json"
FAISS_INDEX_FILE = settings.faiss_dir / "index.faiss"

_ST_MODEL = None


def _get_st_model():
    global _ST_MODEL
    if _ST_MODEL is None and HAS_ST:
        try:
            _ST_MODEL = SentenceTransformer("all-MiniLM-L6-v2")
        except Exception:
            return None
    return _ST_MODEL


SEED_DOCUMENTS = {
    "fincen_rapid_recovery_guideline.md": """# Financial Fraud Rapid Recovery & Asset Freeze Guidelines
1. Human-in-the-Loop Authorization: Automated fraud detection platforms may recommend account holds or recovery prioritisation, but a qualified compliance officer or investigator must review and approve any freeze or recall request.
2. Golden Window of Recovery: Funds transferred through unauthorized ACH, wire, or instant payment rails dissipate rapidly across mule networks. Interventions initiated within the first 2 hours preserve significantly higher balances than delayed interventions after 8+ hours.
3. Evidence Preservation: Every SAR or asset-hold escalation must cite exact transaction IDs, timestamps, source/destination account identifiers, and observed net balances.
""",
    "fatf_mule_layering_red_flags.md": """# FATF Money Mule & Layering Red Flags
- Fan-Out Splitting: A single compromised or hub account rapidly distributes incoming stolen funds across 3 or more secondary mule accounts in smaller tranches to evade threshold alerts.
- Fan-In Consolidation: Multiple mule accounts transfer funds into a single exit or cash-out account within a narrow time window.
- Pass-Through Velocity: Mule accounts typically exhibit near-zero prior balance, sudden large inflows, and immediate 90%+ balance drain via TRANSFER or CASH_OUT.
""",
    "synthetic_case_playbook_01.md": """# RecoverAI Synthetic Case Study #01: Multi-Hop Mule Ring
In synthetic benchmark scenarios (PaySim / AMLSim), fraud rings frequently route funds from a victim account through an intermediate Mule Hub, split across 4 mule accounts, and consolidate at an exit cash-out node.
Recommended investigative steps:
1. Reconstruct chronological multi-hop paths (t_0 <= t_1 <= t_2).
2. Rank accounts with remaining observed net balance and high dissipation risk.
3. Cross-check SHAP feature drivers (balance drain ratio, zero prior destination balance) before recommending hold actions.
""",
}


def _extract_text(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        reader = PdfReader(str(path))
        return "\n".join(page.extract_text() or "" for page in reader.pages)
    return path.read_text(encoding="utf-8", errors="ignore")


def _chunk_text(text: str, doc_name: str, chunk_size: int = 450, overlap: int = 60) -> list[dict[str, Any]]:
    words = text.split()
    if not words:
        return []
    chunks: list[dict[str, Any]] = []
    step = max(50, chunk_size - overlap)
    for idx, start in enumerate(range(0, len(words), step)):
        segment = " ".join(words[start : start + chunk_size])
        cid = hashlib.sha1(f"{doc_name}_{idx}_{segment[:40]}".encode()).hexdigest()[:10]
        chunks.append({
            "chunk_id": cid,
            "doc_name": doc_name,
            "chunk_index": idx,
            "text": segment,
        })
        if start + chunk_size >= len(words):
            break
    return chunks


def rebuild_index() -> dict[str, Any]:
    settings.ensure_directories()
    all_chunks: list[dict[str, Any]] = []
    docs_meta: list[dict[str, Any]] = []

    for doc_path in sorted(settings.rag_docs_dir.glob("*")):
        if doc_path.is_file() and doc_path.suffix.lower() in {".txt", ".md", ".pdf", ".json"}:
            text = _extract_text(doc_path)
            doc_chunks = _chunk_text(text, doc_path.name)
            all_chunks.extend(doc_chunks)
            docs_meta.append({
                "doc_name": doc_path.name,
                "size_bytes": doc_path.stat().st_size,
                "chunk_count": len(doc_chunks),
            })

    write_json(CHUNKS_FILE, {"documents": docs_meta, "chunks": all_chunks})

    backend = "tfidf_local_fallback"
    model = _get_st_model()
    if HAS_FAISS and model is not None and all_chunks:
        texts = [c["text"] for c in all_chunks]
        emb = model.encode(texts, normalize_embeddings=True).astype("float32")
        index = faiss.IndexFlatIP(emb.shape[1])
        index.add(emb)
        faiss.write_index(index, str(FAISS_INDEX_FILE))
        backend = "faiss_sentence_transformers"

    return {
        "document_count": len(docs_meta),
        "chunk_count": len(all_chunks),
        "vector_backend": backend,
        "documents": docs_meta,
    }


def seed_default_documents() -> dict[str, Any]:
    settings.ensure_directories()
    for name, content in SEED_DOCUMENTS.items():
        p = settings.rag_docs_dir / name
        if not p.exists():
            p.write_text(content, encoding="utf-8")
    return rebuild_index()


def list_rag_documents() -> dict[str, Any]:
    data = read_json(CHUNKS_FILE)
    if not data or not data.get("documents"):
        return seed_default_documents()
    return {
        "document_count": len(data.get("documents", [])),
        "chunk_count": len(data.get("chunks", [])),
        "vector_backend": "faiss_sentence_transformers" if (HAS_FAISS and FAISS_INDEX_FILE.exists()) else "tfidf_local_fallback",
        "documents": data.get("documents", []),
    }


def ingest_rag_file(filename: str, content: bytes) -> dict[str, Any]:
    settings.ensure_directories()
    dest = settings.rag_docs_dir / Path(filename).name
    dest.write_bytes(content)
    return rebuild_index()


def query_rag(query: str, top_k: int = 4) -> dict[str, Any]:
    data = read_json(CHUNKS_FILE)
    if not data or not data.get("chunks"):
        seed_default_documents()
        data = read_json(CHUNKS_FILE, {"chunks": []})

    chunks: list[dict[str, Any]] = data.get("chunks", [])
    if not chunks:
        return {
            "query": query,
            "answer": "No policy or investigation documents are indexed yet.",
            "citations": [],
            "vector_backend": "none",
        }

    results: list[dict[str, Any]] = []
    backend = "tfidf_local_fallback"
    model = _get_st_model()

    if HAS_FAISS and model is not None and FAISS_INDEX_FILE.exists():
        try:
            index = faiss.read_index(str(FAISS_INDEX_FILE))
            q_emb = model.encode([query], normalize_embeddings=True).astype("float32")
            scores, idxs = index.search(q_emb, min(top_k, len(chunks)))
            for score, idx in zip(scores[0], idxs[0]):
                if idx >= 0:
                    c = chunks[idx]
                    results.append({**c, "score": round(float(score), 4)})
            backend = "faiss_sentence_transformers"
        except Exception:
            results = []

    if not results:
        texts = [c["text"] for c in chunks]
        vec = TfidfVectorizer(stop_words="english")
        mat = vec.fit_transform(texts + [query])
        sims = cosine_similarity(mat[-1], mat[:-1]).flatten()
        top_idxs = np.argsort(sims)[::-1][: min(top_k, len(chunks))]
        for idx in top_idxs:
            if sims[idx] > 0.01:
                c = chunks[int(idx)]
                results.append({**c, "score": round(float(sims[idx]), 4)})

    if not results:
        return {
            "query": query,
            "answer": "No matching policy or case evidence was found in the indexed documents. RecoverAI will not invent policy or evidence.",
            "citations": [],
            "vector_backend": backend,
        }

    # Grounded synthesis (never invent facts outside retrieved chunks)
    evidence_bullets = [f"[{r['doc_name']}#{r['chunk_index']}] {r['text'][:280].strip()}..." for r in results]
    answer = (
        f"Based on {len(results)} retrieved local document excerpt(s) (never inventing external policy):\n\n"
        + "\n\n".join(evidence_bullets)
    )

    return {
        "query": query,
        "answer": answer,
        "citations": [
            {
                "doc_name": r["doc_name"],
                "chunk_id": r["chunk_id"],
                "chunk_index": r["chunk_index"],
                "score": r["score"],
                "excerpt": r["text"],
            }
            for r in results
        ],
        "vector_backend": backend,
    }
