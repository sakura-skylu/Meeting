from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.models import MaterialStatus, MeetingStatus, ReviewStatus, UserRole


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    display_name: str
    role: UserRole
    is_active: bool


class UserCreate(BaseModel):
    username: str
    display_name: str
    password: str
    role: UserRole
    is_active: bool = True


class MeetingBase(BaseModel):
    title: str
    meeting_time: datetime | None = None
    location: str | None = None
    status: MeetingStatus = MeetingStatus.draft


class MeetingCreate(MeetingBase):
    pass


class MeetingUpdate(BaseModel):
    title: str | None = None
    meeting_time: datetime | None = None
    location: str | None = None
    status: MeetingStatus | None = None


class MeetingOut(MeetingBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_by_id: int
    created_at: datetime
    updated_at: datetime


class MeetingSummaryOut(BaseModel):
    material_count: int
    pending_review_count: int
    approved_count: int
    rejected_count: int
    publish_record_count: int
    qrcode_count: int


class MaterialUpdate(BaseModel):
    name: str | None = None
    material_type: str | None = None
    meeting_id: int | None = None
    include_in_publish: bool | None = None


class MaterialOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    material_type: str
    meeting_id: int
    original_file_path: str
    preview_pdf_path: str | None
    conversion_error: str | None
    include_in_publish: bool
    status: MaterialStatus
    version: int
    created_by_id: int
    created_at: datetime
    updated_at: datetime


class SubmitReviewIn(BaseModel):
    reviewer_id: int


class ReviewDecisionIn(BaseModel):
    comment: str | None = None


class ReviewTaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    material_id: int
    reviewer_id: int
    status: ReviewStatus
    comment: str | None
    submitted_at: datetime
    reviewed_at: datetime | None
    material: MaterialOut


class PublishRecordOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    meeting_id: int
    version: int
    token: str
    static_page_path: str
    material_snapshot: list[dict]
    published_by_id: int
    created_at: datetime


class QRCodeCreate(BaseModel):
    publish_record_id: int
    expires_at: datetime | None = None


class QRCodeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    publish_record_id: int
    url: str
    image_path: str
    expires_at: datetime | None
    version: int
    is_active: bool
    created_at: datetime


class ArchiveCreate(BaseModel):
    entity_type: str
    entity_id: int
    reason: str | None = None


class ArchiveOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    entity_type: str
    entity_id: int
    reason: str | None
    archived_by_id: int
    created_at: datetime
