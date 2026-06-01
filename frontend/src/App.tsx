import {
  Archive,
  ArrowLeft,
  CalendarDays,
  FileCheck2,
  FileText,
  LogOut,
  QrCode,
  Send,
  Shield,
  Upload,
  Users
} from "lucide-react";
import { FormEvent, ReactNode, useEffect, useMemo, useState } from "react";
import {
  api,
  ArchiveRecord,
  Material,
  Meeting,
  MeetingSummary,
  PublishRecord,
  QRCodeRecord,
  ReviewTask,
  Role,
  setToken,
  User
} from "./api";

type MainView = "meetings" | "users";
type DetailTab = "info" | "materials" | "reviews" | "publish" | "archives";

type MeetingRow = {
  meeting: Meeting;
  summary: MeetingSummary | null;
};

type DetailData = {
  meeting: Meeting;
  summary: MeetingSummary;
  users: User[];
  materials: Material[];
  reviews: ReviewTask[];
  publishRecords: PublishRecord[];
  qrcodes: QRCodeRecord[];
  archives: ArchiveRecord[];
};

const emptySummary: MeetingSummary = {
  material_count: 0,
  pending_review_count: 0,
  approved_count: 0,
  rejected_count: 0,
  publish_record_count: 0,
  qrcode_count: 0
};

const roleLabel: Record<Role, string> = {
  super_admin: "超级管理员",
  material_admin: "材料管理员",
  reviewer: "审核人员"
};

const statusLabel: Record<string, string> = {
  draft: "草稿",
  active: "进行中",
  archived: "已归档",
  conversion_failed: "转换失败",
  pending_review: "待审核",
  approved: "已通过",
  rejected: "已驳回",
  published: "已发布",
  pending: "待审核"
};

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [mainView, setMainView] = useState<MainView>("meetings");
  const [selectedMeetingId, setSelectedMeetingId] = useState<number | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>("info");
  const [meetingRows, setMeetingRows] = useState<MeetingRow[]>([]);
  const [detailData, setDetailData] = useState<DetailData | null>(null);
  const [users, setUsers] = useState<User[]>([]);

  async function refreshMeetingList() {
    const meetings = await api.meetings();
    const rows = await Promise.all(
      meetings.map(async (meeting) => ({
        meeting,
        summary: await api.meetingSummary(meeting.id).catch(() => null)
      }))
    );
    setMeetingRows(rows);
  }

  async function refreshDetail(meetingId = selectedMeetingId) {
    if (!meetingId || !user) return;
    const [meeting, summary, materials, reviews, publishRecords, qrcodes, archives] = await Promise.all([
      api.meeting(meetingId),
      api.meetingSummary(meetingId),
      api.materials(meetingId),
      api.reviews(meetingId),
      api.publishRecords(meetingId),
      api.qrcodes(meetingId),
      api.archives(undefined, undefined, meetingId)
    ]);
    const availableUsers = user.role === "reviewer" ? [] : await api.users().catch(() => []);
    setDetailData({ meeting, summary, users: availableUsers, materials, reviews, publishRecords, qrcodes, archives });
  }

  async function refreshUsers() {
    setUsers(await api.users());
  }

  useEffect(() => {
    api
      .me()
      .then(setUser)
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    refreshMeetingList().catch(showError);
    if (user.role === "super_admin") refreshUsers().catch(showError);
  }, [user]);

  useEffect(() => {
    if (!selectedMeetingId || !user) return;
    refreshDetail(selectedMeetingId).catch(showError);
  }, [selectedMeetingId, user]);

  function showError(error: unknown) {
    setToast(error instanceof Error ? error.message : "操作失败");
  }

  function showSuccess(message: string) {
    setToast(message);
    setTimeout(() => setToast(null), 2600);
  }

  async function withRefresh(action: () => Promise<unknown>, message: string, mode: "list" | "detail" | "users" = "detail") {
    try {
      await action();
      if (mode === "users") await refreshUsers();
      if (mode === "list") await refreshMeetingList();
      if (mode === "detail") {
        await refreshDetail();
        await refreshMeetingList();
      }
      showSuccess(message);
    } catch (error) {
      showError(error);
    }
  }

  if (loading) return <div className="center-screen">正在加载系统...</div>;
  if (!user) return <Login onLogin={setUser} />;

  const currentTitle = selectedMeetingId ? "会议详情" : mainView === "users" ? "用户角色" : "会议列表";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">会</div>
          <div>
            <strong>会议材料管理系统</strong>
            <span>Meeting Center</span>
          </div>
        </div>
        <nav>
          <button
            className={mainView === "meetings" && !selectedMeetingId ? "active" : ""}
            onClick={() => {
              setMainView("meetings");
              setSelectedMeetingId(null);
            }}
          >
            <CalendarDays size={18} />
            会议列表
          </button>
          {user.role === "super_admin" && (
            <button
              className={mainView === "users" ? "active" : ""}
              onClick={() => {
                setMainView("users");
                setSelectedMeetingId(null);
              }}
            >
              <Users size={18} />
              用户角色
            </button>
          )}
        </nav>
      </aside>
      <main className="workspace">
        <header className="topbar">
          <div>
            <h1>{currentTitle}</h1>
            <p>以会议为单位管理材料、审核、发布和二维码分发</p>
          </div>
          <div className="user-box">
            <Shield size={17} />
            <span>{user.display_name}</span>
            <em>{roleLabel[user.role]}</em>
            <button
              className="icon-button"
              title="退出登录"
              onClick={() => {
                setToken(null);
                setUser(null);
              }}
            >
              <LogOut size={17} />
            </button>
          </div>
        </header>
        {toast && <div className="toast">{toast}</div>}
        {selectedMeetingId && detailData ? (
          <MeetingDetail
            data={detailData}
            user={user}
            tab={detailTab}
            setTab={setDetailTab}
            onBack={() => {
              setSelectedMeetingId(null);
              setDetailData(null);
              setDetailTab("info");
            }}
            onAction={withRefresh}
          />
        ) : mainView === "users" ? (
          <UsersView users={users} onAction={withRefresh} />
        ) : (
          <MeetingList
            rows={meetingRows}
            user={user}
            onSelect={(meetingId) => {
              setSelectedMeetingId(meetingId);
              setDetailTab("info");
            }}
            onAction={withRefresh}
          />
        )}
      </main>
    </div>
  );
}

function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("admin123");
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await api.login(username, password);
      onLogin(await api.me());
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    }
  }

  return (
    <div className="login-screen">
      <form className="login-panel" onSubmit={submit}>
        <div className="login-mark">会</div>
        <h1>会议材料管理系统</h1>
        <p>管理员与审核人员登录</p>
        <label>
          账号
          <input value={username} onChange={(event) => setUsername(event.target.value)} />
        </label>
        <label>
          密码
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        {error && <div className="form-error">{error}</div>}
        <button className="primary-button">登录系统</button>
        <div className="login-hints">admin/admin123 · manager/manager123 · reviewer/reviewer123</div>
      </form>
    </div>
  );
}

function MeetingList({
  rows,
  user,
  onSelect,
  onAction
}: {
  rows: MeetingRow[];
  user: User;
  onSelect: (meetingId: number) => void;
  onAction: (action: () => Promise<unknown>, message: string, mode?: "list" | "detail" | "users") => void;
}) {
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [meetingTime, setMeetingTime] = useState("");
  const canManage = user.role !== "reviewer";

  return (
    <section className="content-stack">
      {canManage && (
        <Panel title="创建会议">
          <form
            className="meeting-create-row"
            onSubmit={(event) => {
              event.preventDefault();
              onAction(
                () => api.createMeeting({ title, location, meeting_time: meetingTime ? new Date(meetingTime).toISOString() : undefined }),
                "会议已创建",
                "list"
              );
              setTitle("");
              setLocation("");
              setMeetingTime("");
            }}
          >
            <input placeholder="会议名称" value={title} onChange={(event) => setTitle(event.target.value)} required />
            <input placeholder="会议地点" value={location} onChange={(event) => setLocation(event.target.value)} />
            <input type="datetime-local" value={meetingTime} onChange={(event) => setMeetingTime(event.target.value)} />
            <button className="primary-button">创建会议</button>
          </form>
        </Panel>
      )}
      <Panel title="会议列表">
        <table>
          <thead>
            <tr>
              <th>会议名称</th>
              <th>时间</th>
              <th>地点</th>
              <th>状态</th>
              <th>材料</th>
              <th>待审核</th>
              <th>发布版本</th>
              <th>创建时间</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ meeting, summary }) => (
              <tr key={meeting.id}>
                <td>
                  <button className="link-button" onClick={() => onSelect(meeting.id)}>
                    {meeting.title}
                  </button>
                </td>
                <td>{meeting.meeting_time ? formatDate(meeting.meeting_time) : "-"}</td>
                <td>{meeting.location || "-"}</td>
                <td>
                  <Status value={meeting.status} />
                </td>
                <td>{summary?.material_count ?? "-"}</td>
                <td>{summary?.pending_review_count ?? "-"}</td>
                <td>{summary?.publish_record_count ?? "-"}</td>
                <td>{formatDate(meeting.created_at)}</td>
                <td>
                  <button className="small-button" onClick={() => onSelect(meeting.id)}>
                    进入
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </section>
  );
}

function MeetingDetail({
  data,
  user,
  tab,
  setTab,
  onBack,
  onAction
}: {
  data: DetailData;
  user: User;
  tab: DetailTab;
  setTab: (tab: DetailTab) => void;
  onBack: () => void;
  onAction: (action: () => Promise<unknown>, message: string, mode?: "list" | "detail" | "users") => void;
}) {
  const tabs: Array<{ key: DetailTab; label: string; icon: ReactNode }> = [
    { key: "info", label: "会议信息", icon: <FileText size={16} /> },
    { key: "materials", label: "材料管理", icon: <Upload size={16} /> },
    { key: "reviews", label: "审核记录", icon: <FileCheck2 size={16} /> },
    { key: "publish", label: "发布与二维码", icon: <QrCode size={16} /> },
    { key: "archives", label: "归档记录", icon: <Archive size={16} /> }
  ];

  return (
    <section className="content-stack">
      <div className="breadcrumb-row">
        <button className="ghost-button" onClick={onBack}>
          <ArrowLeft size={16} />
          会议列表
        </button>
        <span>/</span>
        <strong>{data.meeting.title}</strong>
      </div>
      <section className="meeting-hero">
        <div>
          <h2>{data.meeting.title}</h2>
          <p>
            {data.meeting.meeting_time ? formatDate(data.meeting.meeting_time) : "未设置会议时间"} · {data.meeting.location || "未设置地点"}
          </p>
        </div>
        <Status value={data.meeting.status} />
      </section>
      <div className="stat-grid">
        <Stat label="材料总数" value={data.summary.material_count} />
        <Stat label="待审核" value={data.summary.pending_review_count} />
        <Stat label="已通过" value={data.summary.approved_count} />
        <Stat label="发布版本" value={data.summary.publish_record_count} />
        <Stat label="二维码" value={data.summary.qrcode_count} />
      </div>
      <div className="tabs">
        {tabs.map((item) => (
          <button key={item.key} className={tab === item.key ? "active" : ""} onClick={() => setTab(item.key)}>
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>
      {tab === "info" && <MeetingInfo meeting={data.meeting} user={user} onAction={onAction} />}
      {tab === "materials" && <MeetingMaterials data={data} user={user} onAction={onAction} />}
      {tab === "reviews" && <Reviews reviews={data.reviews} onAction={onAction} />}
      {tab === "publish" && <PublishAndQRCodes data={data} user={user} onAction={onAction} />}
      {tab === "archives" && <MeetingArchives data={data} user={user} onAction={onAction} />}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="stat-card static">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function MeetingInfo({
  meeting,
  user,
  onAction
}: {
  meeting: Meeting;
  user: User;
  onAction: (action: () => Promise<unknown>, message: string, mode?: "list" | "detail" | "users") => void;
}) {
  const [title, setTitle] = useState(meeting.title);
  const [location, setLocation] = useState(meeting.location ?? "");
  const [meetingTime, setMeetingTime] = useState(toDateTimeInput(meeting.meeting_time));
  const [status, setStatus] = useState<Meeting["status"]>(meeting.status);
  const canManage = user.role !== "reviewer";

  useEffect(() => {
    setTitle(meeting.title);
    setLocation(meeting.location ?? "");
    setMeetingTime(toDateTimeInput(meeting.meeting_time));
    setStatus(meeting.status);
  }, [meeting]);

  return (
    <Panel title="会议信息">
      <form
        className="form-grid two-columns"
        onSubmit={(event) => {
          event.preventDefault();
          onAction(
            () =>
              api.updateMeeting(meeting.id, {
                title,
                location,
                meeting_time: meetingTime ? new Date(meetingTime).toISOString() : null,
                status
              }),
            "会议信息已更新"
          );
        }}
      >
        <label>
          会议名称
          <input value={title} onChange={(event) => setTitle(event.target.value)} disabled={!canManage} required />
        </label>
        <label>
          会议地点
          <input value={location} onChange={(event) => setLocation(event.target.value)} disabled={!canManage} />
        </label>
        <label>
          会议时间
          <input type="datetime-local" value={meetingTime} onChange={(event) => setMeetingTime(event.target.value)} disabled={!canManage} />
        </label>
        <label>
          会议状态
          <select value={status} onChange={(event) => setStatus(event.target.value as Meeting["status"])} disabled={!canManage}>
            <option value="draft">草稿</option>
            <option value="active">进行中</option>
            <option value="archived">已归档</option>
          </select>
        </label>
        {canManage && <button className="primary-button">保存会议信息</button>}
      </form>
    </Panel>
  );
}

function MeetingMaterials({
  data,
  user,
  onAction
}: {
  data: DetailData;
  user: User;
  onAction: (action: () => Promise<unknown>, message: string, mode?: "list" | "detail" | "users") => void;
}) {
  const reviewers = data.users.filter((item) => item.role === "reviewer");
  const [name, setName] = useState("");
  const [materialType, setMaterialType] = useState("议题材料");
  const [file, setFile] = useState<File | null>(null);
  const canManage = user.role !== "reviewer";

  function upload(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    const form = new FormData();
    form.set("meeting_id", String(data.meeting.id));
    form.set("name", name);
    form.set("material_type", materialType);
    form.set("include_in_publish", "true");
    form.set("file", file);
    onAction(() => api.uploadMaterial(form), "材料已上传");
    setName("");
    setFile(null);
  }

  return (
    <section className="content-stack">
      {canManage && (
        <Panel title="上传材料">
          <form className="upload-row meeting-upload" onSubmit={upload}>
            <input placeholder="材料名称" value={name} onChange={(event) => setName(event.target.value)} required />
            <select value={materialType} onChange={(event) => setMaterialType(event.target.value)}>
              <option>会议议程</option>
              <option>议题材料</option>
              <option>附件说明</option>
            </select>
            <input type="file" accept=".doc,.docx,.ppt,.pptx,.xls,.xlsx,.pdf" onChange={(event) => setFile(event.target.files?.[0] ?? null)} required />
            <button className="primary-button">
              <Upload size={16} />
              上传材料
            </button>
          </form>
        </Panel>
      )}
      <Panel title="当前会议材料">
        <MaterialTable
          materials={data.materials}
          reviewers={reviewers}
          canManage={canManage}
          onSubmitReview={(materialId, reviewerId) => onAction(() => api.submitReview(materialId, reviewerId), "已提交审核")}
          onArchive={(materialId) => onAction(() => api.archive("material", materialId, "会议详情中归档材料"), "材料已归档")}
        />
      </Panel>
    </section>
  );
}

function MaterialTable({
  materials,
  reviewers,
  canManage,
  onSubmitReview,
  onArchive
}: {
  materials: Material[];
  reviewers: User[];
  canManage: boolean;
  onSubmitReview: (materialId: number, reviewerId: number) => void;
  onArchive: (materialId: number) => void;
}) {
  const [reviewerByMaterial, setReviewerByMaterial] = useState<Record<number, string>>({});
  return (
    <table>
      <thead>
        <tr>
          <th>材料名称</th>
          <th>类型</th>
          <th>状态</th>
          <th>版本</th>
          <th>预览</th>
          {canManage && <th>操作</th>}
        </tr>
      </thead>
      <tbody>
        {materials.map((material) => (
          <tr key={material.id}>
            <td>
              <strong>{material.name}</strong>
              {material.conversion_error && <small>{material.conversion_error}</small>}
            </td>
            <td>{material.material_type}</td>
            <td>
              <Status value={material.status} />
            </td>
            <td>v{material.version}</td>
            <td>
              {material.preview_pdf_path ? (
                <a href={`/files/${material.preview_pdf_path}`} target="_blank" rel="noreferrer">
                  预览 PDF
                </a>
              ) : (
                "-"
              )}
            </td>
            {canManage && (
              <td>
                <div className="inline-actions wrap">
                  <select
                    value={reviewerByMaterial[material.id] ?? ""}
                    onChange={(event) => setReviewerByMaterial({ ...reviewerByMaterial, [material.id]: event.target.value })}
                  >
                    <option value="">选择审核人</option>
                    {reviewers.map((reviewer) => (
                      <option key={reviewer.id} value={reviewer.id}>
                        {reviewer.display_name}
                      </option>
                    ))}
                  </select>
                  <button
                    className="small-button"
                    disabled={!reviewerByMaterial[material.id] || material.status === "conversion_failed"}
                    onClick={() => onSubmitReview(material.id, Number(reviewerByMaterial[material.id]))}
                  >
                    提交审核
                  </button>
                  <button className="small-button danger" onClick={() => onArchive(material.id)}>
                    归档
                  </button>
                </div>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Reviews({
  reviews,
  onAction
}: {
  reviews: ReviewTask[];
  onAction: (action: () => Promise<unknown>, message: string, mode?: "list" | "detail" | "users") => void;
}) {
  const [comment, setComment] = useState<Record<number, string>>({});
  return (
    <Panel title="审核记录">
      <table>
        <thead>
          <tr>
            <th>材料</th>
            <th>状态</th>
            <th>意见</th>
            <th>提交时间</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {reviews.map((review) => (
            <tr key={review.id}>
              <td>
                <strong>{review.material.name}</strong>
                {review.material.preview_pdf_path && (
                  <a href={`/files/${review.material.preview_pdf_path}`} target="_blank" rel="noreferrer">
                    在线预览
                  </a>
                )}
              </td>
              <td>
                <Status value={review.status} />
              </td>
              <td>
                <input
                  placeholder="填写审核意见"
                  value={comment[review.id] ?? review.comment ?? ""}
                  onChange={(event) => setComment({ ...comment, [review.id]: event.target.value })}
                />
              </td>
              <td>{formatDate(review.submitted_at)}</td>
              <td>
                <div className="inline-actions">
                  <button
                    className="small-button success"
                    disabled={review.status !== "pending"}
                    onClick={() => onAction(() => api.approveReview(review.id, comment[review.id]), "审核已通过")}
                  >
                    通过
                  </button>
                  <button
                    className="small-button danger"
                    disabled={review.status !== "pending"}
                    onClick={() => onAction(() => api.rejectReview(review.id, comment[review.id]), "审核已驳回")}
                  >
                    驳回
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

function PublishAndQRCodes({
  data,
  user,
  onAction
}: {
  data: DetailData;
  user: User;
  onAction: (action: () => Promise<unknown>, message: string, mode?: "list" | "detail" | "users") => void;
}) {
  const [publishId, setPublishId] = useState("");
  const latest = useMemo(() => data.publishRecords[0], [data.publishRecords]);
  const canManage = user.role !== "reviewer";
  return (
    <section className="content-stack">
      {canManage && (
        <Panel title="发布操作">
          <div className="publish-actions">
            <button className="primary-button" onClick={() => onAction(() => api.publishMeeting(data.meeting.id), "发布版本已生成")}>
              <Send size={16} />
              生成发布版本
            </button>
            <select value={publishId} onChange={(event) => setPublishId(event.target.value)}>
              <option value="">选择发布记录</option>
              {data.publishRecords.map((record) => (
                <option key={record.id} value={record.id}>
                  #{record.id} v{record.version}
                </option>
              ))}
            </select>
            <button
              className="secondary-button"
              disabled={!publishId && !latest}
              onClick={() => onAction(() => api.createQrcode(Number(publishId || latest?.id)), "二维码已生成")}
            >
              <QrCode size={16} />
              生成二维码
            </button>
          </div>
        </Panel>
      )}
      <Panel title="发布记录">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>版本</th>
              <th>材料数</th>
              <th>公开链接</th>
              <th>时间</th>
            </tr>
          </thead>
          <tbody>
            {data.publishRecords.map((record) => (
              <tr key={record.id}>
                <td>#{record.id}</td>
                <td>v{record.version}</td>
                <td>{record.material_snapshot.length}</td>
                <td>
                  <a href={`/public/${record.token}`} target="_blank" rel="noreferrer">
                    打开发布页
                  </a>
                </td>
                <td>{formatDate(record.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      <Panel title="二维码">
        <div className="qr-grid">
          {data.qrcodes.map((code) => (
            <div className="qr-card" key={code.id}>
              <img src={`/files/${code.image_path}`} alt="二维码" />
              <strong>发布记录 #{code.publish_record_id}</strong>
              <a href={code.url} target="_blank" rel="noreferrer">
                {code.url}
              </a>
              <Status value={code.is_active ? "active" : "archived"} />
            </div>
          ))}
        </div>
      </Panel>
    </section>
  );
}

function MeetingArchives({
  data,
  user,
  onAction
}: {
  data: DetailData;
  user: User;
  onAction: (action: () => Promise<unknown>, message: string, mode?: "list" | "detail" | "users") => void;
}) {
  const canManage = user.role !== "reviewer";
  return (
    <section className="content-stack">
      {canManage && (
        <Panel title="归档操作">
          <button className="secondary-button" onClick={() => onAction(() => api.archive("meeting", data.meeting.id, "会议详情中归档会议"), "会议已归档")}>
            <Archive size={16} />
            归档当前会议
          </button>
        </Panel>
      )}
      <Panel title="当前会议归档记录">
        <table>
          <thead>
            <tr>
              <th>对象类型</th>
              <th>对象 ID</th>
              <th>原因</th>
              <th>归档时间</th>
            </tr>
          </thead>
          <tbody>
            {data.archives.map((item) => (
              <tr key={item.id}>
                <td>{item.entity_type}</td>
                <td>{item.entity_id}</td>
                <td>{item.reason || "-"}</td>
                <td>{formatDate(item.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </section>
  );
}

function UsersView({
  users,
  onAction
}: {
  users: User[];
  onAction: (action: () => Promise<unknown>, message: string, mode?: "list" | "detail" | "users") => void;
}) {
  const [form, setForm] = useState({ username: "", display_name: "", password: "", role: "reviewer" as Role });
  return (
    <section className="content-grid">
      <Panel title="新增用户">
        <form
          className="form-grid"
          onSubmit={(event) => {
            event.preventDefault();
            onAction(() => api.createUser(form), "用户已创建", "users");
          }}
        >
          <input placeholder="账号" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} />
          <input placeholder="姓名" value={form.display_name} onChange={(event) => setForm({ ...form, display_name: event.target.value })} />
          <input placeholder="初始密码" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />
          <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as Role })}>
            <option value="material_admin">材料管理员</option>
            <option value="reviewer">审核人员</option>
            <option value="super_admin">超级管理员</option>
          </select>
          <button className="primary-button">创建用户</button>
        </form>
      </Panel>
      <Panel title="用户角色" wide>
        <table>
          <thead>
            <tr>
              <th>账号</th>
              <th>姓名</th>
              <th>角色</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>
            {users.map((item) => (
              <tr key={item.id}>
                <td>{item.username}</td>
                <td>{item.display_name}</td>
                <td>{roleLabel[item.role]}</td>
                <td>{item.is_active ? "启用" : "停用"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </section>
  );
}

function Panel({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className={wide ? "panel wide" : "panel"}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Status({ value }: { value: string }) {
  return <span className={`status status-${value}`}>{statusLabel[value] ?? value}</span>;
}

function formatDate(value: string) {
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function toDateTimeInput(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}
