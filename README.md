# 会议材料管理与二维码发布系统

基于 `FastAPI + PostgreSQL + Vite React` 的会议材料管理系统。后台支持会议、材料、审核、发布、二维码与归档管理；扫码用户无需登录，可直接访问发布版本的静态页面。

## 技术栈

- 后端：Python FastAPI, SQLAlchemy 2.x, Alembic, PostgreSQL
- 前端：Vite, React, TypeScript
- 文件：本地服务器目录存储，数据库保存路径与业务元数据
- 转换：LibreOffice headless 转 PDF，Ghostscript/PyMuPDF 压缩 PDF

## 快速启动

1. 启动 PostgreSQL：

```bash
docker compose up -d postgres
```

2. 后端：

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload
```

默认账号：

- 超级管理员：`admin / admin123`
- 材料管理员：`manager / manager123`
- 审核人员：`reviewer / reviewer123`

3. 前端：

```bash
cd frontend
npm install
npm run dev
```

前端默认代理到 `http://localhost:8000`。

## 文件转换依赖

生产环境建议安装：

- LibreOffice：用于 `doc/docx/ppt/pptx/xls/xlsx` 转 PDF
- Ghostscript：用于生成低分辨率 PDF
- PyMuPDF：可选备用 PDF 压缩库，可按需额外安装 `pip install pymupdf`

如果未安装外部转换工具，PDF 文件仍可直接用于预览；Office 文件会被标记为转换失败并在后台显示错误信息。
