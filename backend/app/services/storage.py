import shutil
import uuid
from pathlib import Path

from fastapi import UploadFile

from app.config import settings


def ensure_storage() -> None:
    for folder in ("originals", "previews", "public", "qrcodes"):
        (settings.storage_path / folder).mkdir(parents=True, exist_ok=True)


def unique_filename(filename: str) -> str:
    suffix = Path(filename).suffix.lower()
    return f"{uuid.uuid4().hex}{suffix}"


def save_upload(upload: UploadFile) -> Path:
    ensure_storage()
    target = settings.storage_path / "originals" / unique_filename(upload.filename or "upload.bin")
    with target.open("wb") as buffer:
        shutil.copyfileobj(upload.file, buffer)
    return target


def relative_to_storage(path: Path) -> str:
    return str(path.resolve().relative_to(settings.storage_path)).replace("\\", "/")


def storage_file(relative_path: str) -> Path:
    return settings.storage_path / relative_path

