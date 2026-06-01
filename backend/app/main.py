from datetime import datetime, timezone
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select
from sqlalchemy import or_
from sqlalchemy.orm import Session, selectinload

from app.config import settings
from app.db import get_db
from app.deps import get_current_user, require_roles
from app.models import (
    ArchiveRecord,
    Material,
    MaterialStatus,
    Meeting,
    MeetingStatus,
    PublishRecord,
    QRCodeRecord,
    ReviewStatus,
    ReviewTask,
    User,
    UserRole,
)
from app.schemas import (
    ArchiveCreate,
    ArchiveOut,
    MaterialOut,
    MaterialUpdate,
    MeetingCreate,
    MeetingOut,
    MeetingSummaryOut,
    MeetingUpdate,
    PublishRecordOut,
    QRCodeCreate,
    QRCodeOut,
    ReviewDecisionIn,
    ReviewTaskOut,
    SubmitReviewIn,
    TokenOut,
    UserCreate,
    UserOut,
)
from app.security import create_access_token, hash_password, verify_password
from app.services.conversion import convert_to_preview_pdf
from app.services.publishing import assert_qrcode_accessible, create_publish_record, create_qrcode, public_page_path
from app.services.storage import relative_to_storage, save_upload, storage_file

app = FastAPI(title="会议材料管理系统 API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

settings.storage_path.mkdir(parents=True, exist_ok=True)
app.mount("/files", StaticFiles(directory=settings.storage_path), name="files")


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/auth/login", response_model=TokenOut)
def login(username: str = Form(...), password: str = Form(...), db: Session = Depends(get_db)) -> TokenOut:
    user = db.scalar(select(User).where(User.username == username))
    if not user or not user.is_active or not verify_password(password, user.password_hash):
        raise HTTPException(status_code=401, detail="用户名或密码错误")
    token = create_access_token(str(user.id), {"role": user.role.value})
    return TokenOut(access_token=token)


@app.get("/api/me", response_model=UserOut)
def me(current_user: User = Depends(get_current_user)) -> User:
    return current_user


@app.get("/api/users", response_model=list[UserOut])
def list_users(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.super_admin, UserRole.material_admin)),
) -> list[User]:
    query = select(User).order_by(User.id)
    if current_user.role == UserRole.material_admin:
        query = query.where(User.role == UserRole.reviewer, User.is_active.is_(True))
    return list(db.scalars(query).all())


@app.post("/api/users", response_model=UserOut)
def create_user(
    payload: UserCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.super_admin)),
) -> User:
    if db.scalar(select(User).where(User.username == payload.username)):
        raise HTTPException(status_code=400, detail="用户名已存在")
    user = User(
        username=payload.username,
        display_name=payload.display_name,
        password_hash=hash_password(payload.password),
        role=payload.role,
        is_active=payload.is_active,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@app.get("/api/meetings", response_model=list[MeetingOut])
def list_meetings(
    include_archived: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[Meeting]:
    query = select(Meeting).order_by(Meeting.created_at.desc())
    if not include_archived:
        query = query.where(Meeting.status != MeetingStatus.archived)
    return list(db.scalars(query).all())


@app.get("/api/meetings/{meeting_id}", response_model=MeetingOut)
def get_meeting(
    meeting_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Meeting:
    meeting = db.get(Meeting, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="会议不存在")
    return meeting


@app.get("/api/meetings/{meeting_id}/summary", response_model=MeetingSummaryOut)
def get_meeting_summary(
    meeting_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MeetingSummaryOut:
    if not db.get(Meeting, meeting_id):
        raise HTTPException(status_code=404, detail="会议不存在")

    material_count = db.scalar(select(func.count()).select_from(Material).where(Material.meeting_id == meeting_id)) or 0
    pending_review_count = (
        db.scalar(
            select(func.count())
            .select_from(ReviewTask)
            .join(Material)
            .where(Material.meeting_id == meeting_id, ReviewTask.status == ReviewStatus.pending)
        )
        or 0
    )
    approved_count = (
        db.scalar(select(func.count()).select_from(Material).where(Material.meeting_id == meeting_id, Material.status == MaterialStatus.approved))
        or 0
    )
    rejected_count = (
        db.scalar(select(func.count()).select_from(Material).where(Material.meeting_id == meeting_id, Material.status == MaterialStatus.rejected))
        or 0
    )
    publish_record_count = db.scalar(select(func.count()).select_from(PublishRecord).where(PublishRecord.meeting_id == meeting_id)) or 0
    qrcode_count = (
        db.scalar(
            select(func.count())
            .select_from(QRCodeRecord)
            .join(PublishRecord)
            .where(PublishRecord.meeting_id == meeting_id)
        )
        or 0
    )
    return MeetingSummaryOut(
        material_count=material_count,
        pending_review_count=pending_review_count,
        approved_count=approved_count,
        rejected_count=rejected_count,
        publish_record_count=publish_record_count,
        qrcode_count=qrcode_count,
    )


@app.post("/api/meetings", response_model=MeetingOut)
def create_meeting(
    payload: MeetingCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.super_admin, UserRole.material_admin)),
) -> Meeting:
    meeting = Meeting(**payload.model_dump(), created_by_id=current_user.id)
    db.add(meeting)
    db.commit()
    db.refresh(meeting)
    return meeting


@app.patch("/api/meetings/{meeting_id}", response_model=MeetingOut)
def update_meeting(
    meeting_id: int,
    payload: MeetingUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.super_admin, UserRole.material_admin)),
) -> Meeting:
    meeting = db.get(Meeting, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="会议不存在")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(meeting, field, value)
    db.commit()
    db.refresh(meeting)
    return meeting


@app.delete("/api/meetings/{meeting_id}")
def delete_meeting(
    meeting_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.super_admin, UserRole.material_admin)),
) -> dict[str, bool]:
    meeting = db.get(Meeting, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="会议不存在")
    db.delete(meeting)
    db.commit()
    return {"ok": True}


@app.get("/api/materials", response_model=list[MaterialOut])
def list_materials(
    meeting_id: int | None = None,
    include_archived: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[Material]:
    query = select(Material).order_by(Material.created_at.desc())
    if meeting_id:
        query = query.where(Material.meeting_id == meeting_id)
    if not include_archived:
        query = query.where(Material.status != MaterialStatus.archived)
    return list(db.scalars(query).all())


@app.post("/api/materials/upload", response_model=MaterialOut)
def upload_material(
    meeting_id: int = Form(...),
    name: str = Form(...),
    material_type: str = Form(...),
    include_in_publish: bool = Form(True),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.super_admin, UserRole.material_admin)),
) -> Material:
    if not db.get(Meeting, meeting_id):
        raise HTTPException(status_code=404, detail="会议不存在")
    original_path = save_upload(file)
    preview_path, conversion_error = convert_to_preview_pdf(original_path)
    material = Material(
        meeting_id=meeting_id,
        name=name,
        material_type=material_type,
        include_in_publish=include_in_publish,
        original_file_path=relative_to_storage(original_path),
        preview_pdf_path=preview_path,
        conversion_error=conversion_error,
        status=MaterialStatus.conversion_failed if conversion_error and not preview_path else MaterialStatus.draft,
        created_by_id=current_user.id,
    )
    db.add(material)
    db.commit()
    db.refresh(material)
    return material


@app.patch("/api/materials/{material_id}", response_model=MaterialOut)
def update_material(
    material_id: int,
    payload: MaterialUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.super_admin, UserRole.material_admin)),
) -> Material:
    material = db.get(Material, material_id)
    if not material:
        raise HTTPException(status_code=404, detail="材料不存在")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(material, field, value)
    material.version += 1
    db.commit()
    db.refresh(material)
    return material


@app.delete("/api/materials/{material_id}")
def delete_material(
    material_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.super_admin, UserRole.material_admin)),
) -> dict[str, bool]:
    material = db.get(Material, material_id)
    if not material:
        raise HTTPException(status_code=404, detail="材料不存在")
    db.delete(material)
    db.commit()
    return {"ok": True}


@app.post("/api/materials/{material_id}/submit-review", response_model=ReviewTaskOut)
def submit_review(
    material_id: int,
    payload: SubmitReviewIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.super_admin, UserRole.material_admin)),
) -> ReviewTask:
    material = db.get(Material, material_id)
    reviewer = db.get(User, payload.reviewer_id)
    if not material:
        raise HTTPException(status_code=404, detail="材料不存在")
    if material.status == MaterialStatus.conversion_failed:
        raise HTTPException(status_code=400, detail="转换失败的材料不能提交审核")
    if not reviewer or reviewer.role != UserRole.reviewer or not reviewer.is_active:
        raise HTTPException(status_code=400, detail="审核人员无效")
    task = ReviewTask(material_id=material.id, reviewer_id=reviewer.id)
    material.status = MaterialStatus.pending_review
    db.add(task)
    db.commit()
    task = db.scalar(select(ReviewTask).options(selectinload(ReviewTask.material)).where(ReviewTask.id == task.id))
    return task


@app.get("/api/reviews/pending", response_model=list[ReviewTaskOut])
def pending_reviews(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.reviewer, UserRole.super_admin)),
) -> list[ReviewTask]:
    query = select(ReviewTask).options(selectinload(ReviewTask.material)).where(ReviewTask.status == ReviewStatus.pending)
    if current_user.role == UserRole.reviewer:
        query = query.where(ReviewTask.reviewer_id == current_user.id)
    return list(db.scalars(query.order_by(ReviewTask.submitted_at.desc())).all())


@app.get("/api/reviews", response_model=list[ReviewTaskOut])
def list_reviews(
    meeting_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ReviewTask]:
    query = select(ReviewTask).options(selectinload(ReviewTask.material)).order_by(ReviewTask.submitted_at.desc())
    if meeting_id:
        query = query.join(Material).where(Material.meeting_id == meeting_id)
    if current_user.role == UserRole.reviewer:
        query = query.where(ReviewTask.reviewer_id == current_user.id)
    return list(db.scalars(query).all())


@app.post("/api/reviews/{review_id}/approve", response_model=ReviewTaskOut)
def approve_review(
    review_id: int,
    payload: ReviewDecisionIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.reviewer, UserRole.super_admin)),
) -> ReviewTask:
    return decide_review(db, current_user, review_id, ReviewStatus.approved, payload.comment)


@app.post("/api/reviews/{review_id}/reject", response_model=ReviewTaskOut)
def reject_review(
    review_id: int,
    payload: ReviewDecisionIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.reviewer, UserRole.super_admin)),
) -> ReviewTask:
    return decide_review(db, current_user, review_id, ReviewStatus.rejected, payload.comment)


def decide_review(db: Session, current_user: User, review_id: int, status: ReviewStatus, comment: str | None) -> ReviewTask:
    task = db.scalar(select(ReviewTask).options(selectinload(ReviewTask.material)).where(ReviewTask.id == review_id))
    if not task:
        raise HTTPException(status_code=404, detail="审核任务不存在")
    if current_user.role == UserRole.reviewer and task.reviewer_id != current_user.id:
        raise HTTPException(status_code=403, detail="不能处理其他审核人的任务")
    if task.status != ReviewStatus.pending:
        raise HTTPException(status_code=400, detail="该审核任务已处理")
    task.status = status
    task.comment = comment
    task.reviewed_at = datetime.now(timezone.utc)
    task.material.status = MaterialStatus.approved if status == ReviewStatus.approved else MaterialStatus.rejected
    db.commit()
    db.refresh(task)
    return task


@app.post("/api/publish/meetings/{meeting_id}", response_model=PublishRecordOut)
def publish_meeting(
    meeting_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.super_admin, UserRole.material_admin)),
) -> PublishRecord:
    meeting = db.get(Meeting, meeting_id)
    if not meeting:
        raise HTTPException(status_code=404, detail="会议不存在")
    return create_publish_record(db, meeting, current_user.id)


@app.get("/api/publish-records", response_model=list[PublishRecordOut])
def list_publish_records(
    meeting_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[PublishRecord]:
    query = select(PublishRecord).order_by(PublishRecord.created_at.desc())
    if meeting_id:
        query = query.where(PublishRecord.meeting_id == meeting_id)
    return list(db.scalars(query).all())


@app.post("/api/qrcodes", response_model=QRCodeOut)
def create_qrcode_record(
    payload: QRCodeCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.super_admin, UserRole.material_admin)),
) -> QRCodeRecord:
    publish_record = db.get(PublishRecord, payload.publish_record_id)
    if not publish_record:
        raise HTTPException(status_code=404, detail="发布记录不存在")
    return create_qrcode(db, publish_record, payload.expires_at)


@app.get("/api/qrcodes", response_model=list[QRCodeOut])
def list_qrcodes(
    meeting_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[QRCodeRecord]:
    query = select(QRCodeRecord).order_by(QRCodeRecord.created_at.desc())
    if meeting_id:
        query = query.join(PublishRecord).where(PublishRecord.meeting_id == meeting_id)
    return list(db.scalars(query).all())


@app.post("/api/archive", response_model=ArchiveOut)
def archive_entity(
    payload: ArchiveCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.super_admin, UserRole.material_admin)),
) -> ArchiveRecord:
    if payload.entity_type == "meeting":
        entity = db.get(Meeting, payload.entity_id)
        if entity:
            entity.status = MeetingStatus.archived
    elif payload.entity_type == "material":
        entity = db.get(Material, payload.entity_id)
        if entity:
            entity.status = MaterialStatus.archived
    elif payload.entity_type == "qrcode":
        entity = db.get(QRCodeRecord, payload.entity_id)
        if entity:
            entity.is_active = False
    else:
        entity = True
    if not entity:
        raise HTTPException(status_code=404, detail="归档对象不存在")
    record = ArchiveRecord(**payload.model_dump(), archived_by_id=current_user.id)
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


@app.get("/api/archive", response_model=list[ArchiveOut])
def list_archive_records(
    entity_type: str | None = None,
    entity_id: int | None = None,
    meeting_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[ArchiveRecord]:
    query = select(ArchiveRecord).order_by(ArchiveRecord.created_at.desc())
    if meeting_id:
        material_ids = select(Material.id).where(Material.meeting_id == meeting_id)
        query = query.where(
            or_(
                (ArchiveRecord.entity_type == "meeting") & (ArchiveRecord.entity_id == meeting_id),
                (ArchiveRecord.entity_type == "material") & ArchiveRecord.entity_id.in_(material_ids),
            )
        )
    if entity_type:
        query = query.where(ArchiveRecord.entity_type == entity_type)
    if entity_id:
        query = query.where(ArchiveRecord.entity_id == entity_id)
    return list(db.scalars(query).all())


@app.get("/public/{publish_token}")
def public_publish_page(publish_token: str, db: Session = Depends(get_db)) -> FileResponse:
    publish_record = assert_qrcode_accessible(db, publish_token)
    path = public_page_path(publish_record)
    if not Path(path).exists():
        raise HTTPException(status_code=404, detail="静态发布页不存在")
    return FileResponse(path, media_type="text/html")
