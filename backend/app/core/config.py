from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    demo_mode: bool = True
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"

    data_dir: str = str(ROOT_DIR / "data")
    mlflow_tracking_uri: str = f"file:///{(ROOT_DIR / 'data' / 'mlflow').as_posix()}"

    backend_host: str = "127.0.0.1"
    backend_port: int = 8000
    frontend_origin: str = "http://localhost:5173"

    @property
    def data_path(self) -> Path:
        p = Path(self.data_dir)
        if not p.is_absolute():
            p = ROOT_DIR / p
        return p

    @property
    def raw_dir(self) -> Path:
        return self.data_path / "raw"

    @property
    def normalized_dir(self) -> Path:
        return self.data_path / "normalized"

    @property
    def models_dir(self) -> Path:
        return self.data_path / "models"

    @property
    def rag_docs_dir(self) -> Path:
        return self.data_path / "rag_docs"

    @property
    def faiss_dir(self) -> Path:
        return self.data_path / "faiss_index"

    @property
    def reports_dir(self) -> Path:
        return self.data_path / "reports"

    @property
    def mlflow_dir(self) -> Path:
        return self.data_path / "mlflow"

    @property
    def is_live_gemini(self) -> bool:
        return bool(self.gemini_api_key.strip()) and not self.demo_mode

    def ensure_directories(self) -> None:
        for d in [
            self.data_path,
            self.raw_dir,
            self.normalized_dir,
            self.models_dir,
            self.rag_docs_dir,
            self.faiss_dir,
            self.reports_dir,
            self.mlflow_dir,
        ]:
            d.mkdir(parents=True, exist_ok=True)


settings = Settings()
settings.ensure_directories()
