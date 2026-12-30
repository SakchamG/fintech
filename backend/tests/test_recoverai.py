from pathlib import Path
import sys
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app
from app.services.dataset_service import generate_synthetic_dataset
from app.services.graph_service import analyze_graph
from app.services.ml_service import train_and_evaluate
from app.services.predictive_service import run_predictive_analysis
from app.services.rag_service import query_rag, seed_default_documents
from app.services.recovery_service import prioritize_recovery, run_recovery_simulation
from app.agents.investigation_graph import run_investigation_workflow


client = TestClient(app)


def test_dataset_ingestion_paysim_and_amlsim():
    ps_meta = generate_synthetic_dataset("paysim", num_rows=400, seed=11)
    assert ps_meta["schema_type"] == "paysim"
    assert ps_meta["original_row_count"] >= 400
    assert ps_meta["row_count"] == 200
    assert Path(ps_meta["raw_path"]).exists()
    assert Path(ps_meta["normalized_path"]).exists()

    aml_meta = generate_synthetic_dataset("amlsim", num_rows=400, seed=12)
    assert aml_meta["schema_type"] == "amlsim"
    assert aml_meta["row_count"] == 200
    assert aml_meta["fraud_count"] > 0


def test_ml_and_shap_pipeline():
    ds = generate_synthetic_dataset("paysim", num_rows=500, seed=42)
    ml = train_and_evaluate(ds["dataset_id"])
    assert "xgboost" in ml["metrics"]
    assert "random_forest" in ml["metrics"]
    assert "isolation_forest" in ml["metrics"]
    assert len(ml["shap_importance"]) > 0
    assert 0.0 <= ml["metrics"]["xgboost"]["roc_auc"] <= 1.0


def test_graph_intelligence_chronological_and_motifs():
    ds = generate_synthetic_dataset("paysim", num_rows=500, seed=42)
    g = analyze_graph(ds["dataset_id"], max_hops=3)
    assert g["graph_stats"]["total_nodes"] > 10
    assert len(g["react_flow"]["nodes"]) > 0
    for path in g["chronological_paths"]:
        steps = [h["step"] for h in path["hops"]]
        assert steps == sorted(steps)


def test_predictive_ai_and_recovery_and_simulator():
    ds = generate_synthetic_dataset("paysim", num_rows=500, seed=42)
    pred = run_predictive_analysis(ds["dataset_id"])
    assert len(pred["predictions"]) > 0
    assert pred["predictions"][0]["is_estimated"] is True

    rec = prioritize_recovery(ds["dataset_id"])
    assert rec["total_ranked_accounts"] > 0
    assert rec["ranked_accounts"][0]["amount_labels"]["observed_net_balance"] == "OBSERVED"
    assert rec["ranked_accounts"][0]["amount_labels"]["estimated_recoverable_amount"] == "ESTIMATED"

    sim1 = run_recovery_simulation(initial_fraud_amount=100000.0, seed=99)
    sim2 = run_recovery_simulation(initial_fraud_amount=100000.0, seed=99)
    assert sim1["is_synthetic_simulation"] is True
    assert sim1["outcomes"]["timely_simulated_preserved"] == sim2["outcomes"]["timely_simulated_preserved"]
    assert sim1["outcomes"]["timely_simulated_preserved"] > sim1["outcomes"]["delayed_simulated_preserved"]


def test_rag_and_langgraph_human_checkpoint():
    seed_default_documents()
    rag_hit = query_rag("FinCEN rapid recovery human approval", top_k=3)
    assert len(rag_hit["citations"]) > 0

    rag_miss = query_rag("xylophonequantumunicornnonexistentterm", top_k=3)
    assert rag_miss["citations"] == []

    # Checkpoint pause when human_approved=False
    paused = run_investigation_workflow(human_approved=False)
    assert paused["status"] == "awaiting_human_approval"
    assert paused["evidence_verification"]["passed"] is True

    # Resume with human_approved=True
    completed = run_investigation_workflow(
        target_account=paused["target_account"],
        human_approved=True,
        thread_id=paused["thread_id"],
    )
    assert completed["status"] == "completed"
    assert "report_id" in completed["final_report"]


def test_api_endpoints():
    resp = client.get("/api/system/status")
    assert resp.status_code == 200
    assert resp.json()["app"] == "RecoverAI"

    resp_sim = client.post("/api/simulator/run", json={"initial_fraud_amount": 50000, "seed": 7})
    assert resp_sim.status_code == 200
    assert resp_sim.json()["is_synthetic_simulation"] is True
    assert len(resp_sim.json()["timing_scenarios"]) == 4

    resp_flow = client.get("/api/simulation/money-flow?mode=demo_inr")
    assert resp_flow.status_code == 200
    flow_data = resp_flow.json()
    assert flow_data["is_synthetic_demo"] is True
    assert len(flow_data["events"]) >= 5

    resp_pipe = client.post("/api/pipeline/trace-transaction", json={"tx_id": "SIM-103", "mode": "demo_inr"})
    assert resp_pipe.status_code == 200
    assert len(resp_pipe.json()["stages"]) == 12

    resp_inv = client.post("/api/graph/investigate-flow", json={})
    assert resp_inv.status_code == 200
    assert "connected_accounts" in resp_inv.json()

    resp_risky = client.get("/api/investigation/risky-accounts")
    assert resp_risky.status_code == 200
    risky_list = resp_risky.json()["risky_accounts"]
    assert len(risky_list) > 0

    resp_ws = client.post("/api/investigation/workspace", json={"account": risky_list[0]["account"], "max_hops": 2})
    assert resp_ws.status_code == 200
    ws_data = resp_ws.json()
    assert len(ws_data["timeline"]) > 0
    assert "supervised" in ws_data["timeline"][0]
    assert "isolation_forest" in ws_data["timeline"][0]
    assert len(ws_data["sankey"]["nodes"]) > 0
    assert len(ws_data["journey_steps"]) > 0
    assert "unique_original_funds" in ws_data["fund_distribution"]

    tx0 = ws_data["timeline"][0]
    resp_exp = client.post("/api/investigation/explain-step", json={
        "tx_id": tx0["tx_id"],
        "src_account": tx0["src_account"],
        "dst_account": tx0["dst_account"],
        "amount": tx0["amount"],
        "risk_score": tx0["risk_score"],
        "supervised": tx0["supervised"],
        "isolation_forest": tx0["isolation_forest"],
    })
    assert resp_exp.status_code == 200
    assert "simple_summary" in resp_exp.json()

    resp_ask = client.post("/api/investigation/ask", json={
        "question": "Why was this account marked risky?",
        "context": {"focus_account": risky_list[0]["account"], "current_tx": tx0},
    })
    assert resp_ask.status_code == 200
    assert len(resp_ask.json()["answer"]) > 10
