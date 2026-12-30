import hashlib
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
import numpy as np
import pandas as pd

from app.core.config import settings
from app.core.storage import read_csv, read_json, write_csv, write_json


ACTIVE_DATASET_FILE = settings.data_path / "active_dataset.json"

PAYSIM_REQUIRED = {"step", "type", "amount", "nameOrig", "nameDest"}
AMLSIM_COLS = {"orig_acct", "dest_acct", "base_amt", "is_sar"}


def _detect_schema(df: pd.DataFrame, schema_hint: str | None = None) -> str:
    if schema_hint and schema_hint.lower() in {"paysim", "amlsim"}:
        return schema_hint.lower()
    cols = set(df.columns)
    if PAYSIM_REQUIRED.issubset(cols) or "oldbalanceOrg" in cols:
        return "paysim"
    if AMLSIM_COLS.intersection(cols) or {"sender", "receiver"}.issubset(cols):
        return "amlsim"
    return "paysim" if "nameOrig" in cols else "amlsim"


def _normalize_paysim(df: pd.DataFrame) -> pd.DataFrame:
    out = pd.DataFrame()
    out["tx_id"] = [f"PS-{i:06d}" for i in range(len(df))]
    out["step"] = pd.to_numeric(df.get("step", 0), errors="coerce").fillna(0).astype(int)
    base_ts = datetime(2026, 1, 1, tzinfo=timezone.utc)
    out["timestamp"] = [(base_ts + timedelta(hours=int(s))).isoformat() for s in out["step"]]
    out["tx_type"] = df.get("type", "TRANSFER").astype(str).str.upper()
    out["amount"] = pd.to_numeric(df.get("amount", 0.0), errors="coerce").fillna(0.0)
    out["src_account"] = df.get("nameOrig", "UNKNOWN").astype(str)
    out["dst_account"] = df.get("nameDest", "UNKNOWN").astype(str)
    out["src_old_balance"] = pd.to_numeric(df.get("oldbalanceOrg", 0.0), errors="coerce").fillna(0.0)
    out["src_new_balance"] = pd.to_numeric(df.get("newbalanceOrig", 0.0), errors="coerce").fillna(0.0)
    out["dst_old_balance"] = pd.to_numeric(df.get("oldbalanceDest", 0.0), errors="coerce").fillna(0.0)
    out["dst_new_balance"] = pd.to_numeric(df.get("newbalanceDest", 0.0), errors="coerce").fillna(0.0)
    fraud_col = df["isFraud"] if "isFraud" in df.columns else 0
    out["is_fraud"] = pd.to_numeric(fraud_col, errors="coerce").fillna(0).astype(int).clip(0, 1)
    out["source_schema"] = "paysim"
    return out


def _normalize_amlsim(df: pd.DataFrame) -> pd.DataFrame:
    out = pd.DataFrame()
    id_col = "tran_id" if "tran_id" in df.columns else ("tx_id" if "tx_id" in df.columns else None)
    out["tx_id"] = df[id_col].astype(str) if id_col else [f"AML-{i:06d}" for i in range(len(df))]

    step_col = "step" if "step" in df.columns else ("tran_timestamp" if "tran_timestamp" in df.columns else None)
    if step_col and pd.api.types.is_numeric_dtype(df[step_col]):
        out["step"] = pd.to_numeric(df[step_col], errors="coerce").fillna(0).astype(int)
    else:
        out["step"] = np.arange(len(df), dtype=int)

    base_ts = datetime(2026, 1, 1, tzinfo=timezone.utc)
    if "timestamp" in df.columns:
        out["timestamp"] = df["timestamp"].astype(str)
    else:
        out["timestamp"] = [(base_ts + timedelta(hours=int(s))).isoformat() for s in out["step"]]

    type_col = "tx_type" if "tx_type" in df.columns else ("type" if "type" in df.columns else None)
    out["tx_type"] = df[type_col].astype(str).str.upper() if type_col else "WIRE"

    amt_col = "base_amt" if "base_amt" in df.columns else ("amount" if "amount" in df.columns else None)
    out["amount"] = pd.to_numeric(df[amt_col], errors="coerce").fillna(0.0) if amt_col else 0.0

    src_col = "orig_acct" if "orig_acct" in df.columns else ("src_account" if "src_account" in df.columns else "nameOrig")
    dst_col = "dest_acct" if "dest_acct" in df.columns else ("dst_account" if "dst_account" in df.columns else "nameDest")
    out["src_account"] = df[src_col].astype(str) if src_col in df.columns else "UNKNOWN"
    out["dst_account"] = df[dst_col].astype(str) if dst_col in df.columns else "UNKNOWN"

    out["src_old_balance"] = pd.to_numeric(df.get("orig_balance", 0.0), errors="coerce").fillna(0.0)
    out["src_new_balance"] = (out["src_old_balance"] - out["amount"]).clip(lower=0.0)
    out["dst_old_balance"] = pd.to_numeric(df.get("dest_balance", 0.0), errors="coerce").fillna(0.0)
    out["dst_new_balance"] = out["dst_old_balance"] + out["amount"]

    sar_col = "is_sar" if "is_sar" in df.columns else ("isFraud" if "isFraud" in df.columns else None)
    out["is_fraud"] = pd.to_numeric(df[sar_col], errors="coerce").fillna(0).astype(int).clip(0, 1) if sar_col else 0
    out["source_schema"] = "amlsim"
    return out


def compute_quality_report(raw_df: pd.DataFrame, norm_df: pd.DataFrame) -> dict[str, Any]:
    missing = {str(k): int(v) for k, v in raw_df.isna().sum().items() if int(v) > 0}
    dup_rows = int(raw_df.duplicated().sum())
    neg_amounts = int((norm_df["amount"] < 0).sum())
    self_transfers = int((norm_df["src_account"] == norm_df["dst_account"]).sum())
    invalid_ts = int(pd.to_datetime(norm_df["timestamp"], errors="coerce").isna().sum())

    warnings: list[str] = []
    if dup_rows > 0:
        warnings.append(f"{dup_rows} duplicate rows detected in raw dataset.")
    if neg_amounts > 0:
        warnings.append(f"{neg_amounts} negative amounts clamped/flagged.")
    if self_transfers > 0:
        warnings.append(f"{self_transfers} self-transfer transactions detected.")
    if norm_df["is_fraud"].sum() == 0:
        warnings.append("No positive fraud/SAR labels detected; supervised classifiers will use anomaly/heuristic fallback.")

    return {
        "missing_values": missing,
        "duplicate_rows": dup_rows,
        "negative_amounts": neg_amounts,
        "self_transfers": self_transfers,
        "invalid_timestamps": invalid_ts,
        "warnings": warnings,
    }


def ingest_dataframe(
    raw_df: pd.DataFrame,
    filename: str,
    schema_hint: str | None = None,
    raw_bytes: bytes | None = None,
    max_working_rows: int = 200,
) -> dict[str, Any]:
    settings.ensure_directories()
    original_row_count = int(len(raw_df))
    schema_type = _detect_schema(raw_df, schema_hint)
    norm_df = _normalize_paysim(raw_df) if schema_type == "paysim" else _normalize_amlsim(raw_df)
    norm_df["amount"] = norm_df["amount"].clip(lower=0.0)
    # Validate valid records (non-empty accounts)
    valid_mask = (norm_df["src_account"].str.strip() != "") & (norm_df["dst_account"].str.strip() != "")
    norm_df = norm_df[valid_mask].copy()
    valid_row_count = int(len(norm_df))

    # Extract first 200 valid records for the working dataset if > 200 (chronological order preserved)
    norm_df = norm_df.sort_values(["step", "tx_id"]).reset_index(drop=True)
    if max_working_rows > 0 and len(norm_df) > max_working_rows:
        working_df = norm_df.iloc[:max_working_rows].copy()
    else:
        working_df = norm_df.copy()

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    short_hash = hashlib.sha1(f"{filename}_{stamp}_{len(working_df)}".encode()).hexdigest()[:6]
    dataset_id = f"{schema_type}_{stamp}_{short_hash}"

    raw_path = settings.raw_dir / f"{dataset_id}_{Path(filename).name}"
    if raw_bytes is not None:
        raw_path.write_bytes(raw_bytes)
    else:
        write_csv(raw_path, raw_df)

    norm_path = settings.normalized_dir / f"{dataset_id}.csv"
    write_csv(norm_path, working_df)

    quality = compute_quality_report(raw_df, working_df)
    if original_row_count > max_working_rows > 0:
        quality["warnings"].append(
            f"Prototype working cap applied: extracted first {len(working_df)} valid records from {original_row_count} original rows."
        )
    fraud_mask = working_df["is_fraud"] == 1
    meta = {
        "dataset_id": dataset_id,
        "filename": filename,
        "schema_type": schema_type,
        "original_row_count": original_row_count,
        "valid_row_count": valid_row_count,
        "row_count": int(len(working_df)),
        "fraud_count": int(fraud_mask.sum()),
        "fraud_rate": round(float(fraud_mask.mean()) if len(working_df) else 0.0, 5),
        "total_volume": round(float(working_df["amount"].sum()), 2),
        "fraud_volume": round(float(working_df.loc[fraud_mask, "amount"].sum()), 2),
        "unique_accounts": int(pd.concat([working_df["src_account"], working_df["dst_account"]]).nunique()),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "raw_path": str(raw_path),
        "normalized_path": str(norm_path),
        "quality_report": quality,
        "sample_rows": working_df.head(8).to_dict(orient="records"),
    }
    write_json(settings.normalized_dir / f"{dataset_id}.meta.json", meta)
    set_active_dataset(dataset_id)
    return meta


def generate_synthetic_dataset(schema_type: str = "paysim", num_rows: int = 800, seed: int = 42) -> dict[str, Any]:
    rng = np.random.default_rng(seed)
    rows: list[dict[str, Any]] = []
    normal_accounts = [f"C{1000 + i}" for i in range(120)]
    merchant_accounts = [f"M{2000 + i}" for i in range(30)]

    # Background legitimate traffic
    bg_count = max(100, int(num_rows * 0.85))
    for i in range(bg_count):
        step = int(rng.integers(1, 72))
        src = str(rng.choice(normal_accounts))
        tx_type = str(rng.choice(["PAYMENT", "TRANSFER", "CASH_IN", "DEBIT"], p=[0.45, 0.25, 0.2, 0.1]))
        dst = str(rng.choice(merchant_accounts if tx_type == "PAYMENT" else normal_accounts))
        if dst == src:
            dst = merchant_accounts[0]
        amt = float(np.round(rng.lognormal(mean=5.6, sigma=1.1), 2))
        old_org = float(np.round(amt + rng.uniform(500, 15000), 2))
        new_org = float(np.round(old_org - amt, 2))
        old_dst = float(np.round(rng.uniform(200, 20000), 2))
        new_dst = float(np.round(old_dst + amt, 2))
        rows.append({
            "step": step,
            "type": tx_type,
            "amount": amt,
            "nameOrig": src,
            "oldbalanceOrg": old_org,
            "newbalanceOrig": new_org,
            "nameDest": dst,
            "oldbalanceDest": old_dst,
            "newbalanceDest": new_dst,
            "isFraud": 0,
            "isFlaggedFraud": 0,
        })

    # Inject structured multi-hop fraud & laundering rings (fan-out, layering, fan-in)
    rings = max(3, (num_rows - bg_count) // 9 + 1)
    for r in range(rings):
        base_step = int(rng.integers(5, 58))
        origin = f"C_VICTIM_{r:02d}"
        splitter = f"C_MULE_HUB_{r:02d}"
        mules = [f"C_MULE_{r:02d}_{m}" for m in range(4)]
        exit_acct = f"C_EXIT_CASH_{r:02d}"

        total_stolen = float(np.round(rng.uniform(28000, 95000), 2))
        # Hop 1: Victim -> Mule Hub
        rows.append({
            "step": base_step,
            "type": "TRANSFER",
            "amount": total_stolen,
            "nameOrig": origin,
            "oldbalanceOrg": total_stolen + 1200.0,
            "newbalanceOrig": 1200.0,
            "nameDest": splitter,
            "oldbalanceDest": 150.0,
            "newbalanceDest": total_stolen + 150.0,
            "isFraud": 1,
            "isFlaggedFraud": 1 if total_stolen > 50000 else 0,
        })
        # Hop 2: Fan-out splitting from Hub -> 4 Mules
        splits = rng.dirichlet(np.ones(4)) * total_stolen
        for idx, (mule, s_amt) in enumerate(zip(mules, splits)):
            s_amt = float(np.round(s_amt, 2))
            rows.append({
                "step": base_step + 1 + (idx % 2),
                "type": "TRANSFER",
                "amount": s_amt,
                "nameOrig": splitter,
                "oldbalanceOrg": total_stolen,
                "newbalanceOrig": max(0.0, total_stolen - s_amt),
                "nameDest": mule,
                "oldbalanceDest": 0.0,
                "newbalanceDest": s_amt,
                "isFraud": 1,
                "isFlaggedFraud": 0,
            })
            # Hop 3: Fan-in consolidation from Mules -> Exit Account
            rows.append({
                "step": base_step + 3 + (idx % 2),
                "type": "CASH_OUT" if idx % 2 == 0 else "TRANSFER",
                "amount": float(np.round(s_amt * 0.96, 2)),
                "nameOrig": mule,
                "oldbalanceOrg": s_amt,
                "newbalanceOrig": float(np.round(s_amt * 0.04, 2)),
                "nameDest": exit_acct,
                "oldbalanceDest": 0.0,
                "newbalanceDest": float(np.round(s_amt * 0.96, 2)),
                "isFraud": 1,
                "isFlaggedFraud": 0,
            })

    df = pd.DataFrame(rows)
    if schema_type == "amlsim":
        aml_df = pd.DataFrame({
            "tran_id": [f"TX_{i:06d}" for i in range(len(df))],
            "step": df["step"],
            "orig_acct": df["nameOrig"],
            "dest_acct": df["nameDest"],
            "tx_type": df["type"],
            "base_amt": df["amount"],
            "orig_balance": df["oldbalanceOrg"],
            "dest_balance": df["oldbalanceDest"],
            "is_sar": df["isFraud"],
        })
        return ingest_dataframe(aml_df, f"synthetic_amlsim_{num_rows}.csv", schema_hint="amlsim")

    return ingest_dataframe(df, f"synthetic_paysim_{num_rows}.csv", schema_hint="paysim")


def list_datasets() -> list[dict[str, Any]]:
    settings.ensure_directories()
    metas: list[dict[str, Any]] = []
    for meta_file in sorted(settings.normalized_dir.glob("*.meta.json"), reverse=True):
        data = read_json(meta_file)
        if data:
            metas.append(data)
    return metas


def get_active_dataset_id() -> str | None:
    data = read_json(ACTIVE_DATASET_FILE)
    if data and data.get("dataset_id"):
        return data["dataset_id"]
    datasets = list_datasets()
    if datasets:
        set_active_dataset(datasets[0]["dataset_id"])
        return datasets[0]["dataset_id"]
    return None


def set_active_dataset(dataset_id: str) -> str:
    write_json(ACTIVE_DATASET_FILE, {"dataset_id": dataset_id})
    return dataset_id


def delete_dataset(dataset_id: str) -> bool:
    meta_path = settings.normalized_dir / f"{dataset_id}.meta.json"
    norm_path = settings.normalized_dir / f"{dataset_id}.csv"
    if not meta_path.exists() and not norm_path.exists():
        return False
    meta = read_json(meta_path, {})
    raw_path_str = meta.get("raw_path")
    if raw_path_str:
        rp = Path(raw_path_str)
        if rp.exists():
            rp.unlink(missing_ok=True)
    for p in [meta_path, norm_path]:
        if p.exists():
            p.unlink(missing_ok=True)
    if get_active_dataset_id() == dataset_id:
        remaining = list_datasets()
        write_json(ACTIVE_DATASET_FILE, {"dataset_id": remaining[0]["dataset_id"] if remaining else None})
    return True


def load_dataset_df(dataset_id: str | None = None) -> tuple[str, pd.DataFrame, dict[str, Any]]:
    target_id = dataset_id or get_active_dataset_id()
    if not target_id:
        meta = generate_synthetic_dataset("paysim", 600)
        target_id = meta["dataset_id"]
    norm_path = settings.normalized_dir / f"{target_id}.csv"
    meta_path = settings.normalized_dir / f"{target_id}.meta.json"
    if not norm_path.exists():
        raise FileNotFoundError(f"Dataset '{target_id}' not found.")
    return target_id, read_csv(norm_path), read_json(meta_path, {})
