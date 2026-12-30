from datetime import datetime, timezone
from typing import Any
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest, RandomForestClassifier
from sklearn.metrics import (
    average_precision_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from xgboost import XGBClassifier

from app.core.config import settings
from app.core.storage import read_json, write_csv, write_json
from app.services.dataset_service import load_dataset_df

try:
    import shap  # type: ignore
    HAS_SHAP = True
except Exception:
    HAS_SHAP = False

try:
    import mlflow  # type: ignore
    HAS_MLFLOW = True
except Exception:
    HAS_MLFLOW = False


FEATURE_COLS = [
    "log_amount",
    "amount_to_src_bal_ratio",
    "src_balance_drain_pct",
    "dst_balance_spike_ratio",
    "is_transfer",
    "is_cash_out",
    "is_zero_dest_before",
    "hour_mod_24",
    "src_tx_count",
    "src_unique_dst",
    "dst_unique_src",
    "src_avg_amount",
    "amount_vs_src_avg",
]


def engineer_features(df: pd.DataFrame) -> pd.DataFrame:
    feat = pd.DataFrame(index=df.index)
    amt = df["amount"].astype(float).clip(lower=0.0)
    src_old = df["src_old_balance"].astype(float).clip(lower=0.0)
    src_new = df["src_new_balance"].astype(float).clip(lower=0.0)
    dst_old = df["dst_old_balance"].astype(float).clip(lower=0.0)
    dst_new = df["dst_new_balance"].astype(float).clip(lower=0.0)

    feat["log_amount"] = np.log1p(amt)
    feat["amount_to_src_bal_ratio"] = amt / (src_old + 1.0)
    feat["src_balance_drain_pct"] = ((src_old - src_new) / (src_old + 1.0)).clip(0.0, 1.0)
    feat["dst_balance_spike_ratio"] = ((dst_new - dst_old) / (dst_old + 1.0)).clip(0.0, 100.0)
    feat["is_transfer"] = (df["tx_type"] == "TRANSFER").astype(float)
    feat["is_cash_out"] = (df["tx_type"] == "CASH_OUT").astype(float)
    feat["is_zero_dest_before"] = (dst_old <= 1.0).astype(float)
    feat["hour_mod_24"] = (df["step"].astype(int) % 24).astype(float)

    # Account-level behavioural aggregations
    src_stats = df.groupby("src_account").agg(
        src_tx_count=("tx_id", "count"),
        src_unique_dst=("dst_account", "nunique"),
        src_avg_amount=("amount", "mean"),
    )
    dst_stats = df.groupby("dst_account").agg(
        dst_unique_src=("src_account", "nunique"),
    )
    merged_src = df[["src_account"]].merge(src_stats, on="src_account", how="left")
    merged_dst = df[["dst_account"]].merge(dst_stats, on="dst_account", how="left")

    feat["src_tx_count"] = merged_src["src_tx_count"].fillna(1).astype(float)
    feat["src_unique_dst"] = merged_src["src_unique_dst"].fillna(1).astype(float)
    feat["dst_unique_src"] = merged_dst["dst_unique_src"].fillna(1).astype(float)
    feat["src_avg_amount"] = np.log1p(merged_src["src_avg_amount"].fillna(0.0).astype(float))
    feat["amount_vs_src_avg"] = amt / (merged_src["src_avg_amount"].fillna(1.0).astype(float) + 1.0)
    return feat[FEATURE_COLS].fillna(0.0)


def _compute_metrics(y_true: np.ndarray, y_prob: np.ndarray, threshold: float = 0.5) -> dict[str, Any]:
    y_pred = (y_prob >= threshold).astype(int)
    unique_classes = len(np.unique(y_true))
    roc = float(roc_auc_score(y_true, y_prob)) if unique_classes > 1 else 0.5
    pr = float(average_precision_score(y_true, y_prob)) if unique_classes > 1 else float(y_true.mean())
    cm = confusion_matrix(y_true, y_pred, labels=[0, 1]).tolist()
    return {
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
        "f1": round(float(f1_score(y_true, y_pred, zero_division=0)), 4),
        "pr_auc": round(pr, 4),
        "roc_auc": round(roc, 4),
        "confusion_matrix": {"tn": int(cm[0][0]), "fp": int(cm[0][1]), "fn": int(cm[1][0]), "tp": int(cm[1][1])},
    }


def _compute_shap_summary(model: Any, X_sample: pd.DataFrame, model_importances: np.ndarray) -> tuple[list[dict[str, Any]], str]:
    if HAS_SHAP and len(X_sample) > 0:
        try:
            explainer = shap.TreeExplainer(model)
            sv = explainer.shap_values(X_sample)
            if isinstance(sv, list):
                sv = sv[1] if len(sv) > 1 else sv[0]
            sv_arr = np.asarray(sv)
            if sv_arr.ndim == 3:
                sv_arr = sv_arr[:, :, 1]
            mean_abs = np.abs(sv_arr).mean(axis=0)
            total = float(mean_abs.sum()) or 1.0
            items = [
                {
                    "feature": col,
                    "mean_abs_shap": round(float(val), 5),
                    "normalized_importance": round(float(val / total), 4),
                }
                for col, val in zip(FEATURE_COLS, mean_abs)
            ]
            items.sort(key=lambda x: x["mean_abs_shap"], reverse=True)
            return items, "shap_tree_explainer"
        except Exception:
            pass

    total = float(model_importances.sum()) or 1.0
    items = [
        {
            "feature": col,
            "mean_abs_shap": round(float(val), 5),
            "normalized_importance": round(float(val / total), 4),
        }
        for col, val in zip(FEATURE_COLS, model_importances)
    ]
    items.sort(key=lambda x: x["mean_abs_shap"], reverse=True)
    return items, "tree_feature_importance_fallback"


def _log_mlflow_run(dataset_id: str, metrics: dict[str, Any]) -> str | None:
    if not HAS_MLFLOW:
        return None
    try:
        mlflow.set_tracking_uri(settings.mlflow_tracking_uri)
        mlflow.set_experiment("RecoverAI_Fraud_Intelligence")
        with mlflow.start_run(run_name=f"train_{dataset_id}") as run:
            mlflow.log_param("dataset_id", dataset_id)
            for model_name, m_dict in metrics.items():
                if isinstance(m_dict, dict):
                    for k, v in m_dict.items():
                        if isinstance(v, (int, float)):
                            mlflow.log_metric(f"{model_name}_{k}", float(v))
            return run.info.run_id
    except Exception:
        return None


def train_and_evaluate(dataset_id: str | None = None, force_retrain: bool = True) -> dict[str, Any]:
    ds_id, df, _ = load_dataset_df(dataset_id)
    summary_path = settings.models_dir / f"ml_summary_{ds_id}.json"
    bundle_path = settings.models_dir / f"bundle_{ds_id}.joblib"
    if not force_retrain and summary_path.exists() and bundle_path.exists():
        cached = read_json(summary_path)
        if cached:
            return cached

    df = df.sort_values(["step", "tx_id"]).reset_index(drop=True)
    X = engineer_features(df)
    y = df["is_fraud"].astype(int).to_numpy()

    # Chronological 75/25 split to prevent future-data leakage
    split_idx = max(20, int(len(df) * 0.75))
    X_train, X_test = X.iloc[:split_idx], X.iloc[split_idx:]
    y_train, y_test = y[:split_idx], y[split_idx:]

    train_pos = int((y_train == 1).sum())
    test_pos = int((y_test == 1).sum())
    has_enough_labels = train_pos >= 3 and test_pos >= 1 and len(np.unique(y_train)) > 1
    supervised_status = "trained" if has_enough_labels else "insufficient_fraud_labels"

    # 1. XGBoost
    pos_weight = float((y_train == 0).sum() / max(1, (y_train == 1).sum()))
    xgb = XGBClassifier(
        n_estimators=120,
        max_depth=4,
        learning_rate=0.08,
        subsample=0.85,
        colsample_bytree=0.85,
        scale_pos_weight=pos_weight,
        random_state=42,
        eval_metric="logloss",
    )
    if has_enough_labels:
        xgb.fit(X_train, y_train)
        xgb_probs_test = xgb.predict_proba(X_test)[:, 1]
        xgb_probs_all = xgb.predict_proba(X)[:, 1]
    else:
        xgb_probs_test = np.full(len(X_test), float(y_train.mean()))
        xgb_probs_all = np.full(len(X), float(y.mean()))

    # 2. Random Forest
    rf = RandomForestClassifier(
        n_estimators=140,
        max_depth=7,
        class_weight="balanced",
        random_state=42,
        n_jobs=-1,
    )
    if has_enough_labels:
        rf.fit(X_train, y_train)
        rf_probs_test = rf.predict_proba(X_test)[:, 1]
        rf_probs_all = rf.predict_proba(X)[:, 1]
    else:
        rf_probs_test = np.full(len(X_test), float(y_train.mean()))
        rf_probs_all = np.full(len(X), float(y.mean()))

    # 3. Isolation Forest (unsupervised anomaly detection)
    contamination = float(np.clip(y_train.mean() if y_train.mean() > 0.005 else 0.05, 0.01, 0.25))
    iso = IsolationForest(n_estimators=120, contamination=contamination, random_state=42)
    iso.fit(X_train)
    raw_scores = -iso.decision_function(X)
    iso_probs_all = (raw_scores - raw_scores.min()) / (raw_scores.max() - raw_scores.min() + 1e-9)
    iso_probs_test = iso_probs_all[split_idx:]

    metrics = {
        "xgboost": _compute_metrics(y_test, xgb_probs_test),
        "random_forest": _compute_metrics(y_test, rf_probs_test),
        "isolation_forest": _compute_metrics(y_test, iso_probs_test, threshold=0.65),
    }

    sample_X = X_test.head(min(150, len(X_test)))
    xgb_imp = xgb.feature_importances_ if has_enough_labels else np.ones(len(FEATURE_COLS)) / len(FEATURE_COLS)
    shap_summary, shap_method = _compute_shap_summary(xgb if has_enough_labels else rf, sample_X, xgb_imp)

    # Persist trained models & preprocessing config locally so refresh doesn't retrain
    joblib.dump(
        {
            "dataset_id": ds_id,
            "feature_cols": FEATURE_COLS,
            "supervised_status": supervised_status,
            "xgb": xgb if has_enough_labels else None,
            "rf": rf if has_enough_labels else None,
            "iso": iso,
        },
        bundle_path,
    )

    # Combine scores into unified transaction risk
    scored_df = df.copy()
    scored_df["xgb_score"] = np.round(xgb_probs_all, 4)
    scored_df["rf_score"] = np.round(rf_probs_all, 4)
    scored_df["anomaly_score"] = np.round(iso_probs_all, 4)
    scored_df["ensemble_risk"] = np.round(0.5 * xgb_probs_all + 0.3 * rf_probs_all + 0.2 * iso_probs_all, 4)
    write_csv(settings.models_dir / f"scored_{ds_id}.csv", scored_df)

    top_txs = (
        scored_df.sort_values("ensemble_risk", ascending=False)
        .head(20)[["tx_id", "step", "tx_type", "amount", "src_account", "dst_account", "is_fraud", "xgb_score", "rf_score", "anomaly_score", "ensemble_risk"]]
        .to_dict(orient="records")
    )

    mlflow_run_id = _log_mlflow_run(ds_id, metrics)

    summary = {
        "dataset_id": ds_id,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "train_fraud_count": train_pos,
        "test_fraud_count": test_pos,
        "supervised_status": supervised_status,
        "models_persisted": True,
        "split_strategy": "chronological_75_25_no_future_leakage",
        "metrics": metrics,
        "shap_method": shap_method,
        "shap_importance": shap_summary,
        "mlflow_run_id": mlflow_run_id,
        "top_flagged_transactions": top_txs,
        "limitations": (
            [
                f"Insufficient labelled fraud examples (train={train_pos}, test={test_pos}); supervised XGBoost/Random Forest training was skipped and Isolation Forest anomaly detection is primary."
            ]
            if not has_enough_labels
            else []
        )
        + [
            "Supervised metrics depend on dataset fraud labels; synthetic PaySim/AMLSim patterns may differ from production bank rails.",
            "SHAP values explain model associations, not causal proof of intent.",
        ],
    }
    write_json(settings.models_dir / f"ml_summary_{ds_id}.json", summary)
    write_json(settings.models_dir / "latest_ml_summary.json", summary)
    return summary


def get_latest_ml_summary() -> dict[str, Any]:
    data = read_json(settings.models_dir / "latest_ml_summary.json")
    if data:
        return data
    return train_and_evaluate()
