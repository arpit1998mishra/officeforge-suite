"""
OfficeForge Suite - conversion engine
Designed and built by Arpit Mishra - https://arpitmishra.online

One FastAPI app used two ways:
  * online, behind the website, for conversions a browser cannot do itself;
  * on the desktop, as the local sidecar bound to 127.0.0.1 (Phase 5), so files never leave the computer.

It wraps headless LibreOffice, PyMuPDF, pdfplumber, Tesseract and QPDF.
"""
from __future__ import annotations

import hmac
import io
import os
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path
from urllib.parse import quote

import pdfplumber
import pymupdf
import pytesseract
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from openpyxl import Workbook
from openpyxl.styles import Font
from PIL import Image

APP_NAME = "OfficeForge Suite conversion engine"
AUTHOR = "Arpit Mishra"
WEBSITE = "https://arpitmishra.online"
VERSION = "0.1.2"

# 0 means no limit (the desktop sidecar sets this).
MAX_BYTES = int(os.environ.get("OFFICEFORGE_MAX_MB", "100")) * 1024 * 1024
ORIGINS = [o.strip() for o in os.environ.get("OFFICEFORGE_ORIGINS", "*").split(",") if o.strip()]


def find_tool(names: list[str], known_paths: list[str]) -> str | None:
    """Look on PATH first, then in the usual install locations (Windows and macOS rarely add these to PATH)."""
    for name in names:
        found = shutil.which(name)
        if found:
            return found
    return next((p for p in known_paths if Path(p).exists()), None)


SOFFICE = os.environ.get("OFFICEFORGE_SOFFICE") or find_tool(
    ["soffice", "libreoffice"],
    [
        r"C:\Program Files\LibreOffice\program\soffice.exe",
        r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
        "/Applications/LibreOffice.app/Contents/MacOS/soffice",
        "/usr/lib/libreoffice/program/soffice",
        "/opt/libreoffice/program/soffice",
    ],
)
TESSERACT = os.environ.get("OFFICEFORGE_TESSERACT") or find_tool(
    ["tesseract"],
    [r"C:\Program Files\Tesseract-OCR\tesseract.exe", "/opt/homebrew/bin/tesseract", "/usr/local/bin/tesseract"],
)
if TESSERACT:
    pytesseract.pytesseract.tesseract_cmd = TESSERACT
TIMEOUT = int(os.environ.get("OFFICEFORGE_TIMEOUT", "180"))
# When set (the desktop app sets a fresh random value at every launch), every request must carry it.
TOKEN = os.environ.get("OFFICEFORGE_TOKEN", "")

app = FastAPI(title=APP_NAME, version=VERSION, description=f"By {AUTHOR} - {WEBSITE}")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition", "X-OfficeForge-Info"],
)



@app.middleware("http")
async def require_token(request, call_next):
    """Reject requests that do not carry the launch token.

    Without this, any web page open in the user's browser could post files to the
    local engine. CORS preflight (OPTIONS) carries no custom headers, so it is let through.
    """
    if TOKEN and request.method != "OPTIONS":
        supplied = request.headers.get("x-officeforge-token", "")
        if not hmac.compare_digest(supplied, TOKEN):
            return JSONResponse({"detail": "Missing or wrong engine token"}, status_code=401)
    return await call_next(request)


OFFICE_INPUTS = {".doc", ".docx", ".odt", ".rtf", ".xls", ".xlsx", ".ods", ".csv", ".tsv", ".ppt", ".pptx", ".odp", ".html", ".htm", ".txt", ".md"}
IMAGE_INPUTS = {".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp", ".webp", ".gif"}


# ------------------------------------------------------------------ helpers

def fail(status: int, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail=message)


async def receive(upload: UploadFile, allowed: set[str] | None = None) -> tuple[str, bytes]:
    """Read an upload, enforcing the size limit and the allowed extensions."""
    name = Path(upload.filename or "file").name
    ext = Path(name).suffix.lower()
    if allowed is not None and ext not in allowed:
        raise fail(415, f"{name}: this tool accepts {', '.join(sorted(allowed))}")
    data = await upload.read()
    if not data:
        raise fail(400, f"{name} is empty")
    if MAX_BYTES and len(data) > MAX_BYTES:
        raise fail(413, f"{name} is larger than the {MAX_BYTES // (1024 * 1024)} MB limit. The desktop app has no limit.")
    return name, data


def send(data: bytes, filename: str, media: str, info: str = "") -> Response:
    headers = {"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"}
    if info:
        headers["X-OfficeForge-Info"] = quote(info)
    return Response(content=data, media_type=media, headers=headers)


PDF = "application/pdf"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation"


def soffice(source: Path, target_format: str, infilter: str | None = None) -> Path:
    """Convert one file with headless LibreOffice and return the output path."""
    if not SOFFICE:
        raise fail(503, "LibreOffice is not installed on the conversion engine")
    out_dir = source.parent / "out"
    out_dir.mkdir(exist_ok=True)
    # A private profile per call lets several conversions run at once.
    profile = source.parent / "profile"
    cmd = [SOFFICE, f"-env:UserInstallation={profile.as_uri()}", "--headless", "--norestore", "--nolockcheck"]
    if infilter:
        cmd.append(f"--infilter={infilter}")
    cmd += ["--convert-to", target_format, "--outdir", str(out_dir), str(source)]
    try:
        run = subprocess.run(cmd, capture_output=True, text=True, timeout=TIMEOUT)
    except subprocess.TimeoutExpired:
        raise fail(504, f"The conversion took longer than {TIMEOUT} seconds and was stopped")
    produced = sorted(out_dir.iterdir())
    if not produced:
        detail = (run.stderr or run.stdout or "").strip().splitlines()
        raise fail(422, f"LibreOffice could not convert this file. {detail[-1] if detail else ''}".strip())
    return produced[0]


def open_pdf(data: bytes, name: str) -> pymupdf.Document:
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as err:  # noqa: BLE001 - PyMuPDF raises several unrelated types
        raise fail(422, f"{name} is not a readable PDF: {err}")
    if doc.needs_pass:
        raise fail(422, f"{name} is password-protected. Unlock it in PDF Studio first.")
    return doc


def markdown_to_html(text: str) -> str:
    """A small Markdown subset: headings, lists, bold, italic, code, paragraphs."""
    import html
    import re

    def inline(s: str) -> str:
        s = html.escape(s)
        s = re.sub(r"`([^`]+)`", r"<code>\1</code>", s)
        s = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", s)
        s = re.sub(r"\*([^*]+)\*", r"<i>\1</i>", s)
        return re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", r'<a href="\2">\1</a>', s)

    out: list[str] = []
    in_list = in_code = False
    for line in text.splitlines():
        if line.strip().startswith("```"):
            out.append("</pre>" if in_code else "<pre>")
            in_code = not in_code
            continue
        if in_code:
            out.append(html.escape(line))
            continue
        bullet = re.match(r"^\s*[-*+]\s+(.*)", line)
        if bullet:
            if not in_list:
                out.append("<ul>")
                in_list = True
            out.append(f"<li>{inline(bullet.group(1))}</li>")
            continue
        if in_list:
            out.append("</ul>")
            in_list = False
        heading = re.match(r"^(#{1,6})\s+(.*)", line)
        if heading:
            n = len(heading.group(1))
            out.append(f"<h{n}>{inline(heading.group(2))}</h{n}>")
        elif line.strip():
            out.append(f"<p>{inline(line)}</p>")
    if in_list:
        out.append("</ul>")
    if in_code:
        out.append("</pre>")
    return "<html><head><meta charset='utf-8'></head><body style='font-family:sans-serif'>" + "\n".join(out) + "</body></html>"


# ------------------------------------------------------------------- status

@app.get("/health")
def health() -> dict:
    try:
        tesseract = str(pytesseract.get_tesseract_version())
        languages = sorted(l for l in pytesseract.get_languages(config="") if l != "osd")
    except Exception:  # noqa: BLE001
        tesseract, languages = None, []
    return {
        "name": APP_NAME,
        "version": VERSION,
        "author": AUTHOR,
        "website": WEBSITE,
        "libreoffice": bool(SOFFICE),
        "tesseract": tesseract,
        "ocrLanguages": languages,
        "qpdf": bool(shutil.which("qpdf")),
        "maxUploadMb": MAX_BYTES // (1024 * 1024) if MAX_BYTES else None,
    }


# --------------------------------------------------------------- to PDF

@app.post("/convert/to-pdf")
async def to_pdf(file: UploadFile = File(...)) -> Response:
    """Word, Excel, PowerPoint, OpenDocument, HTML, Markdown and text to PDF."""
    name, data = await receive(file, OFFICE_INPUTS)
    stem, ext = Path(name).stem, Path(name).suffix.lower()
    with tempfile.TemporaryDirectory() as tmp:
        if ext == ".md":
            source = Path(tmp) / f"{stem}.html"
            source.write_text(markdown_to_html(data.decode("utf-8", "replace")), encoding="utf-8")
        else:
            source = Path(tmp) / f"input{ext}"
            source.write_bytes(data)
        pdf = soffice(source, "pdf")
        return send(pdf.read_bytes(), f"{stem}.pdf", PDF)


@app.post("/convert/images-to-pdf")
async def images_to_pdf(files: list[UploadFile] = File(...)) -> Response:
    """Image formats a browser cannot decode itself (multi-page TIFF, BMP) to PDF, one page per frame."""
    frames: list[Image.Image] = []
    first = "images"
    for index, upload in enumerate(files):
        name, data = await receive(upload, IMAGE_INPUTS)
        if index == 0:
            first = Path(name).stem
        frames.extend(ocr_pages(name, data))
    buf = io.BytesIO()
    frames[0].save(buf, format="PDF", save_all=True, append_images=frames[1:], resolution=150)
    return send(buf.getvalue(), f"{first}.pdf", PDF, f"{len(frames)} pages")


@app.post("/convert/to-xlsx")
async def to_xlsx(file: UploadFile = File(...)) -> Response:
    """Legacy .xls and .ods workbooks to .xlsx, so the Spreadsheet Studio can open them."""
    name, data = await receive(file, {".xls", ".ods", ".csv", ".tsv"})
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / f"input{Path(name).suffix.lower()}"
        source.write_bytes(data)
        return send(soffice(source, "xlsx").read_bytes(), f"{Path(name).stem}.xlsx", XLSX)


# -------------------------------------------------------------- from PDF

@app.post("/convert/pdf-to-docx")
async def pdf_to_docx(file: UploadFile = File(...)) -> Response:
    name, data = await receive(file, {".pdf"})
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "input.pdf"
        source.write_bytes(data)
        out = soffice(source, "docx:MS Word 2007 XML", infilter="writer_pdf_import")
        return send(out.read_bytes(), f"{Path(name).stem}.docx", DOCX)


@app.post("/convert/pdf-to-pptx")
async def pdf_to_pptx(file: UploadFile = File(...)) -> Response:
    name, data = await receive(file, {".pdf"})
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "input.pdf"
        source.write_bytes(data)
        out = soffice(source, "pptx:Impress MS PowerPoint 2007 XML", infilter="impress_pdf_import")
        return send(out.read_bytes(), f"{Path(name).stem}.pptx", PPTX)


def tables_workbook(tables: list[tuple[str, list[list[str | None]]]]) -> bytes:
    wb = Workbook()
    wb.remove(wb.active)
    for title, rows in tables:
        ws = wb.create_sheet(title[:31])
        for r, row in enumerate(rows, start=1):
            for c, value in enumerate(row, start=1):
                text = (value or "").strip()
                cell = ws.cell(row=r, column=c)
                try:
                    cell.value = float(text.replace(",", "")) if text and text.replace(",", "").replace(".", "", 1).lstrip("-").isdigit() else text
                except ValueError:
                    cell.value = text
                if r == 1:
                    cell.font = Font(bold=True)
        for col in ws.columns:
            width = max((len(str(c.value)) for c in col if c.value is not None), default=8)
            ws.column_dimensions[col[0].column_letter].width = min(60, max(8, width + 2))
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


@app.post("/convert/pdf-to-xlsx")
async def pdf_to_xlsx(file: UploadFile = File(...)) -> Response:
    """Every table found in the PDF becomes its own sheet."""
    name, data = await receive(file, {".pdf"})
    tables: list[tuple[str, list[list[str | None]]]] = []
    try:
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            for number, page in enumerate(pdf.pages, start=1):
                for index, table in enumerate(page.extract_tables(), start=1):
                    rows = [row for row in table if any((cell or "").strip() for cell in row)]
                    if rows:
                        tables.append((f"Page {number} Table {index}", rows))
    except Exception as err:  # noqa: BLE001
        raise fail(422, f"{name} could not be read: {err}")
    if not tables:
        raise fail(422, "No tables were found in this PDF. If it is a scan, use OCR to Excel instead.")
    return send(tables_workbook(tables), f"{Path(name).stem}.xlsx", XLSX, f"{len(tables)} tables extracted")


@app.post("/convert/pdf-to-pdfa")
async def pdf_to_pdfa(file: UploadFile = File(...)) -> Response:
    """Archival PDF/A-2b through LibreOffice's PDF export."""
    name, data = await receive(file, {".pdf"})
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "input.pdf"
        source.write_bytes(data)
        options = 'pdf:draw_pdf_Export:{"SelectPdfVersion":{"type":"long","value":"2"}}'
        out = soffice(source, options, infilter="draw_pdf_import")
        return send(out.read_bytes(), f"{Path(name).stem} - PDFA.pdf", PDF)


# ------------------------------------------------------ compress and repair

LEVELS = {
    # image dpi ceiling, JPEG quality
    "low": (200, 85),
    "recommended": (150, 70),
    "extreme": (96, 45),
}


@app.post("/pdf/compress")
async def compress(file: UploadFile = File(...), level: str = Form("recommended")) -> Response:
    if level not in LEVELS:
        raise fail(400, "level must be low, recommended or extreme")
    name, data = await receive(file, {".pdf"})
    dpi, quality = LEVELS[level]
    doc = open_pdf(data, name)
    try:
        doc.rewrite_images(dpi_threshold=dpi + 20, dpi_target=dpi, quality=quality, lossy=True, lossless=True, bitonal=False, color=True, gray=True, set_to_gray=False)
    except Exception:  # noqa: BLE001 - a PDF without images, or an older PyMuPDF
        pass
    if level == "extreme":
        doc.scrub(metadata=False, attached_files=False, thumbnails=True, xml_metadata=False)
    doc.subset_fonts()
    out = doc.tobytes(garbage=4, deflate=True, deflate_images=True, deflate_fonts=True, clean=True, use_objstms=1)
    doc.close()
    if len(out) >= len(data):
        return send(data, f"{Path(name).stem} - compressed.pdf", PDF, f"already optimal|{len(data)}|{len(data)}")
    return send(out, f"{Path(name).stem} - compressed.pdf", PDF, f"compressed|{len(data)}|{len(out)}")


@app.post("/pdf/repair")
async def repair(file: UploadFile = File(...)) -> Response:
    """Rebuild a damaged file's cross-reference table and object streams."""
    name, data = await receive(file, {".pdf"})
    with tempfile.TemporaryDirectory() as tmp:
        source, target = Path(tmp) / "in.pdf", Path(tmp) / "out.pdf"
        source.write_bytes(data)
        if shutil.which("qpdf"):
            run = subprocess.run(["qpdf", str(source), str(target)], capture_output=True, text=True, timeout=TIMEOUT)
            # Exit code 3 means "repaired with warnings".
            if run.returncode in (0, 3) and target.exists():
                warnings = len([l for l in run.stderr.splitlines() if "WARNING" in l])
                return send(target.read_bytes(), f"{Path(name).stem} - repaired.pdf", PDF, f"{warnings} problems fixed" if warnings else "No damage found; the file was rewritten cleanly")
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
        out = doc.tobytes(garbage=4, clean=True, deflate=True)
        pages = doc.page_count
        doc.close()
    except Exception as err:  # noqa: BLE001
        raise fail(422, f"{name} is too damaged to repair: {err}")
    return send(out, f"{Path(name).stem} - repaired.pdf", PDF, f"Recovered {pages} pages")


# ---------------------------------------------------------------------- OCR

def ocr_pages(name: str, data: bytes, dpi: int = 300) -> list[Image.Image]:
    """Turn a PDF or an image into one PIL image per page."""
    ext = Path(name).suffix.lower()
    if ext == ".pdf":
        doc = open_pdf(data, name)
        pages = []
        for page in doc:
            pix = page.get_pixmap(dpi=dpi, alpha=False)
            pages.append(Image.frombytes("RGB", (pix.width, pix.height), pix.samples))
        doc.close()
        return pages
    try:
        image = Image.open(io.BytesIO(data))
        frames = []
        for index in range(getattr(image, "n_frames", 1)):
            image.seek(index)
            frames.append(image.convert("RGB"))
        return frames
    except Exception as err:  # noqa: BLE001
        raise fail(422, f"{name} is not a readable image: {err}")


def check_languages(lang: str) -> str:
    wanted = [l for l in lang.replace(",", "+").split("+") if l]
    installed = set(pytesseract.get_languages(config=""))
    missing = [l for l in wanted if l not in installed]
    if not wanted or missing:
        raise fail(400, f"OCR language not installed: {', '.join(missing) or lang}")
    return "+".join(wanted)


@app.post("/ocr")
async def ocr(file: UploadFile = File(...), lang: str = Form("eng"), output: str = Form("pdf")) -> Response:
    """output: pdf (searchable PDF), txt (plain text) or xlsx (tables rebuilt from word positions)."""
    if output not in {"pdf", "txt", "xlsx"}:
        raise fail(400, "output must be pdf, txt or xlsx")
    name, data = await receive(file, IMAGE_INPUTS | {".pdf"})
    if not TESSERACT:
        raise fail(503, "Tesseract OCR is not installed. Install it, then restart OfficeForge.")
    languages = check_languages(lang)
    pages = ocr_pages(name, data)
    stem = Path(name).stem

    if output == "pdf":
        merged = pymupdf.open()
        for image in pages:
            part = pymupdf.open(stream=pytesseract.image_to_pdf_or_hocr(image, lang=languages, extension="pdf"), filetype="pdf")
            merged.insert_pdf(part)
            part.close()
        out = merged.tobytes(garbage=3, deflate=True)
        merged.close()
        return send(out, f"{stem} - searchable.pdf", PDF, f"{len(pages)} pages recognised")

    if output == "txt":
        text = "\n\n".join(pytesseract.image_to_string(image, lang=languages).strip() for image in pages)
        return send(text.encode("utf-8"), f"{stem}.txt", "text/plain; charset=utf-8", f"{len(text.split())} words recognised")

    # xlsx: group recognised words into rows by line, and into columns by horizontal gaps.
    tables = []
    for number, image in enumerate(pages, start=1):
        d = pytesseract.image_to_data(image, lang=languages, output_type=pytesseract.Output.DICT)
        lines: dict[tuple[int, int, int], list[tuple[int, int, str]]] = {}
        for i, word in enumerate(d["text"]):
            if word.strip() and float(d["conf"][i]) >= 0:
                lines.setdefault((d["block_num"][i], d["par_num"][i], d["line_num"][i]), []).append((d["left"][i], d["width"][i], word))
        rows = []
        for key in sorted(lines, key=lambda k: min(d["top"][i] for i in range(len(d["text"])) if (d["block_num"][i], d["par_num"][i], d["line_num"][i]) == k and d["text"][i].strip())):
            words = sorted(lines[key])
            gap = max(18, image.width // 60)
            cells, current, right = [], [words[0][2]], words[0][0] + words[0][1]
            for left, width, word in words[1:]:
                if left - right > gap:
                    cells.append(" ".join(current))
                    current = []
                current.append(word)
                right = left + width
            cells.append(" ".join(current))
            rows.append(cells)
        if rows:
            tables.append((f"Page {number}", rows))
    if not tables:
        raise fail(422, "No text was recognised in this file")
    return send(tables_workbook(tables), f"{stem} - OCR.xlsx", XLSX, f"{sum(len(r) for _, r in tables)} rows recognised")


# -------------------------------------------------------------------- batch

@app.post("/convert/batch-to-pdf")
async def batch_to_pdf(files: list[UploadFile] = File(...)) -> Response:
    """Convert several Office files and return them in one .zip."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as archive:
        for upload in files:
            name, data = await receive(upload, OFFICE_INPUTS)
            with tempfile.TemporaryDirectory() as tmp:
                source = Path(tmp) / f"input{Path(name).suffix.lower()}"
                source.write_bytes(data)
                archive.writestr(f"{Path(name).stem}.pdf", soffice(source, "pdf").read_bytes())
    return send(buf.getvalue(), "converted.zip", "application/zip", f"{len(files)} files converted")
