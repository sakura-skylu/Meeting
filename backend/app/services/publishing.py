import html
import uuid
from datetime import datetime, timezone

import qrcode
import qrcode.image.svg
from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Material, MaterialStatus, Meeting, PublishRecord, QRCodeRecord
from app.services.storage import ensure_storage, relative_to_storage, storage_file


def create_publish_record(db: Session, meeting: Meeting, published_by_id: int) -> PublishRecord:
    materials = db.scalars(
        select(Material).where(
            Material.meeting_id == meeting.id,
            Material.include_in_publish.is_(True),
            Material.status == MaterialStatus.approved,
            Material.preview_pdf_path.is_not(None),
        )
    ).all()
    if not materials:
        raise HTTPException(status_code=400, detail="没有可发布的审核通过材料")

    latest_version = db.scalar(select(func.max(PublishRecord.version)).where(PublishRecord.meeting_id == meeting.id)) or 0
    version = latest_version + 1
    token = uuid.uuid4().hex
    snapshot = [
        {
            "id": material.id,
            "name": material.name,
            "material_type": material.material_type,
            "version": material.version,
            "preview_pdf_path": material.preview_pdf_path,
        }
        for material in materials
    ]

    ensure_storage()
    page_dir = settings.storage_path / "public" / token
    page_dir.mkdir(parents=True, exist_ok=True)
    page_path = page_dir / "index.html"
    page_path.write_text(render_static_page(meeting, version, snapshot), encoding="utf-8")

    record = PublishRecord(
        meeting_id=meeting.id,
        version=version,
        token=token,
        static_page_path=relative_to_storage(page_path),
        material_snapshot=snapshot,
        published_by_id=published_by_id,
    )
    db.add(record)
    for material in materials:
        material.status = MaterialStatus.published
    db.commit()
    db.refresh(record)
    return record


def render_static_page(meeting: Meeting, version: int, materials: list[dict]) -> str:
    rows = "\n".join(
        f"""
        <a class="material" href="/files/{html.escape(item['preview_pdf_path'])}" target="_blank" rel="noreferrer">
          <strong>{html.escape(item['name'])}</strong>
          <span>{html.escape(item['material_type'])} · v{item['version']}</span>
        </a>
        """
        for item in materials
    )
    return f"""<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{html.escape(meeting.title)} - 会议材料</title>
  <style>
    body {{ margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f6f7f9; color: #202124; }}
    header {{ background: #a30f1a; color: white; padding: 24px 20px; }}
    main {{ max-width: 760px; margin: 0 auto; padding: 20px; }}
    h1 {{ margin: 0; font-size: 24px; line-height: 1.35; }}
    .meta {{ margin-top: 8px; opacity: .86; font-size: 14px; }}
    .material {{ display: block; padding: 16px; background: white; border: 1px solid #e6e8ec; border-radius: 8px; color: inherit; text-decoration: none; margin-bottom: 12px; }}
    .material strong {{ display: block; font-size: 16px; margin-bottom: 6px; }}
    .material span {{ color: #626975; font-size: 13px; }}
  </style>
</head>
<body>
  <header>
    <h1>{html.escape(meeting.title)}</h1>
    <div class="meta">会议材料发布版本 v{version}</div>
  </header>
  <main>{rows}</main>
</body>
</html>"""


def create_qrcode(db: Session, publish_record: PublishRecord, expires_at) -> QRCodeRecord:
    ensure_storage()
    public_url = f"{settings.public_base_url.rstrip('/')}/public/{publish_record.token}"
    image = qrcode.make(public_url, image_factory=qrcode.image.svg.SvgPathImage)
    image_path = settings.storage_path / "qrcodes" / f"{publish_record.token}.svg"
    image.save(image_path)

    latest_version = db.scalar(select(func.max(QRCodeRecord.version)).where(QRCodeRecord.publish_record_id == publish_record.id)) or 0
    record = QRCodeRecord(
        publish_record_id=publish_record.id,
        url=public_url,
        image_path=relative_to_storage(image_path),
        expires_at=expires_at,
        version=latest_version + 1,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


def assert_qrcode_accessible(db: Session, token: str) -> PublishRecord:
    publish_record = db.scalar(select(PublishRecord).where(PublishRecord.token == token))
    if not publish_record:
        raise HTTPException(status_code=404, detail="发布内容不存在")

    qr_record = db.scalar(
        select(QRCodeRecord)
        .where(QRCodeRecord.publish_record_id == publish_record.id, QRCodeRecord.is_active.is_(True))
        .order_by(QRCodeRecord.created_at.desc())
    )
    if qr_record and qr_record.expires_at and qr_record.expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=410, detail="二维码已过期")
    return publish_record


def public_page_path(record: PublishRecord):
    return storage_file(record.static_page_path)
