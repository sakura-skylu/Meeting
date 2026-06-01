import shutil
import subprocess
import uuid
from pathlib import Path

from app.config import settings
from app.services.storage import ensure_storage, relative_to_storage

SUPPORTED_EXTENSIONS = {".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".pdf"}


def convert_to_preview_pdf(source: Path) -> tuple[str | None, str | None]:
    ensure_storage()
    ext = source.suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        return None, f"不支持的文件格式：{ext}"

    working_pdf = source
    temp_pdf: Path | None = None

    if ext != ".pdf":
        soffice = shutil.which("soffice") or shutil.which("libreoffice")
        if not soffice:
            return None, "未安装 LibreOffice，无法转换 Office 文件"
        temp_dir = settings.storage_path / "previews" / "tmp"
        temp_dir.mkdir(parents=True, exist_ok=True)
        try:
            subprocess.run(
                [soffice, "--headless", "--convert-to", "pdf", "--outdir", str(temp_dir), str(source)],
                check=True,
                capture_output=True,
                text=True,
                timeout=120,
            )
            temp_pdf = temp_dir / f"{source.stem}.pdf"
            if not temp_pdf.exists():
                return None, "LibreOffice 转换未生成 PDF"
            working_pdf = temp_pdf
        except (subprocess.SubprocessError, OSError) as exc:
            return None, f"LibreOffice 转换失败：{exc}"

    target = settings.storage_path / "previews" / f"{uuid.uuid4().hex}.pdf"
    error = compress_pdf(working_pdf, target)
    if error:
        shutil.copyfile(working_pdf, target)
    if temp_pdf and temp_pdf.exists():
        temp_pdf.unlink(missing_ok=True)
    return relative_to_storage(target), error


def compress_pdf(source: Path, target: Path) -> str | None:
    gs = shutil.which("gswin64c") or shutil.which("gswin32c") or shutil.which("gs")
    if gs:
        try:
            subprocess.run(
                [
                    gs,
                    "-sDEVICE=pdfwrite",
                    "-dCompatibilityLevel=1.4",
                    "-dPDFSETTINGS=/screen",
                    "-dNOPAUSE",
                    "-dQUIET",
                    "-dBATCH",
                    f"-sOutputFile={target}",
                    str(source),
                ],
                check=True,
                capture_output=True,
                text=True,
                timeout=120,
            )
            return None
        except (subprocess.SubprocessError, OSError) as exc:
            return f"Ghostscript 压缩失败，已使用原始 PDF：{exc}"

    try:
        import fitz

        document = fitz.open(source)
        document.save(target, garbage=4, deflate=True, clean=True)
        document.close()
        return None
    except Exception as exc:
        return f"PyMuPDF 压缩失败，已使用原始 PDF：{exc}"

