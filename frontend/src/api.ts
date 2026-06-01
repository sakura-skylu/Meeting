export type Role = "super_admin" | "material_admin" | "reviewer";
export type MaterialStatus =
  | "draft"
  | "conversion_failed"
  | "pending_review"
  | "approved"
  | "rejected"
  | "published"
  | "archived";

export interface User {
  id: number;
  username: string;
  display_name: string;
  role: Role;
  is_active: boolean;
}

export interface Meeting {
  id: number;
  title: string;
  meeting_time: string | null;
  location: string | null;
  status: "draft" | "active" | "archived";
  created_by_id: number;
  created_at: string;
  updated_at: string;
}

export interface MeetingSummary {
  material_count: number;
  pending_review_count: number;
  approved_count: number;
  rejected_count: number;
  publish_record_count: number;
  qrcode_count: number;
}

export interface Material {
  id: number;
  name: string;
  material_type: string;
  meeting_id: number;
  original_file_path: string;
  preview_pdf_path: string | null;
  conversion_error: string | null;
  include_in_publish: boolean;
  status: MaterialStatus;
  version: number;
  created_by_id: number;
  created_at: string;
  updated_at: string;
}

export interface ReviewTask {
  id: number;
  material_id: number;
  reviewer_id: number;
  status: "pending" | "approved" | "rejected";
  comment: string | null;
  submitted_at: string;
  reviewed_at: string | null;
  material: Material;
}

export interface PublishRecord {
  id: number;
  meeting_id: number;
  version: number;
  token: string;
  static_page_path: string;
  material_snapshot: Array<Record<string, unknown>>;
  published_by_id: number;
  created_at: string;
}

export interface QRCodeRecord {
  id: number;
  publish_record_id: number;
  url: string;
  image_path: string;
  expires_at: string | null;
  version: number;
  is_active: boolean;
  created_at: string;
}

export interface ArchiveRecord {
  id: number;
  entity_type: string;
  entity_id: number;
  reason: string | null;
  archived_by_id: number;
  created_at: string;
}

const API_BASE = "";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function getToken(): string | null {
  return localStorage.getItem("meeting-materials-token");
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem("meeting-materials-token", token);
  else localStorage.removeItem("meeting-materials-token");
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({ detail: response.statusText }));
    throw new ApiError(response.status, payload.detail || "请求失败");
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const api = {
  async login(username: string, password: string) {
    const body = new URLSearchParams({ username, password });
    const result = await request<{ access_token: string }>("/api/auth/login", {
      method: "POST",
      body,
      headers: { "Content-Type": "application/x-www-form-urlencoded" }
    });
    setToken(result.access_token);
    return result;
  },
  me: () => request<User>("/api/me"),
  users: () => request<User[]>("/api/users"),
  createUser: (payload: { username: string; display_name: string; password: string; role: Role }) =>
    request<User>("/api/users", { method: "POST", body: JSON.stringify(payload) }),
  meetings: () => request<Meeting[]>("/api/meetings"),
  meeting: (id: number) => request<Meeting>(`/api/meetings/${id}`),
  meetingSummary: (id: number) => request<MeetingSummary>(`/api/meetings/${id}/summary`),
  createMeeting: (payload: { title: string; location?: string; meeting_time?: string }) =>
    request<Meeting>("/api/meetings", { method: "POST", body: JSON.stringify(payload) }),
  updateMeeting: (id: number, payload: Partial<{ title: string; location: string; meeting_time: string | null; status: Meeting["status"] }>) =>
    request<Meeting>(`/api/meetings/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  materials: (meetingId?: number) => request<Material[]>(meetingId ? `/api/materials?meeting_id=${meetingId}` : "/api/materials"),
  uploadMaterial: (form: FormData) => request<Material>("/api/materials/upload", { method: "POST", body: form }),
  submitReview: (materialId: number, reviewerId: number) =>
    request<ReviewTask>(`/api/materials/${materialId}/submit-review`, {
      method: "POST",
      body: JSON.stringify({ reviewer_id: reviewerId })
    }),
  reviews: (meetingId?: number) => request<ReviewTask[]>(meetingId ? `/api/reviews?meeting_id=${meetingId}` : "/api/reviews"),
  pendingReviews: () => request<ReviewTask[]>("/api/reviews/pending"),
  approveReview: (id: number, comment?: string) =>
    request<ReviewTask>(`/api/reviews/${id}/approve`, { method: "POST", body: JSON.stringify({ comment }) }),
  rejectReview: (id: number, comment?: string) =>
    request<ReviewTask>(`/api/reviews/${id}/reject`, { method: "POST", body: JSON.stringify({ comment }) }),
  publishMeeting: (meetingId: number) => request<PublishRecord>(`/api/publish/meetings/${meetingId}`, { method: "POST" }),
  publishRecords: (meetingId?: number) =>
    request<PublishRecord[]>(meetingId ? `/api/publish-records?meeting_id=${meetingId}` : "/api/publish-records"),
  qrcodes: (meetingId?: number) => request<QRCodeRecord[]>(meetingId ? `/api/qrcodes?meeting_id=${meetingId}` : "/api/qrcodes"),
  createQrcode: (publish_record_id: number, expires_at?: string) =>
    request<QRCodeRecord>("/api/qrcodes", { method: "POST", body: JSON.stringify({ publish_record_id, expires_at }) }),
  archives: (entityType?: string, entityId?: number, meetingId?: number) => {
    const params = new URLSearchParams();
    if (entityType) params.set("entity_type", entityType);
    if (entityId) params.set("entity_id", String(entityId));
    if (meetingId) params.set("meeting_id", String(meetingId));
    const suffix = params.toString();
    return request<ArchiveRecord[]>(suffix ? `/api/archive?${suffix}` : "/api/archive");
  },
  archive: (entity_type: string, entity_id: number, reason?: string) =>
    request<ArchiveRecord>("/api/archive", { method: "POST", body: JSON.stringify({ entity_type, entity_id, reason }) })
};
