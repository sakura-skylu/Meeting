from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://meeting_user:meeting_pass@localhost:5432/meeting_materials"
    secret_key: str = "change-me-in-production"
    access_token_expire_minutes: int = 720
    storage_root: str = "storage"
    public_base_url: str = "http://localhost:8000"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    @property
    def storage_path(self) -> Path:
        return Path(self.storage_root).resolve()


settings = Settings()

