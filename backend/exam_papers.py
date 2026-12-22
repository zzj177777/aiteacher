"""Private paper archive. Original files, page transcripts and individual questions share a transaction."""
from contextlib import closing
from io import BytesIO
import json
import math
from threading import Lock
from typing import Literal
from urllib.parse import quote
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from PIL import Image, UnidentifiedImageError
import pypdfium2 as pdfium
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from . import courses, exam_analysis as vision, exam_layout, usage
from .session_service import token_value
from .session_store import LOCK, connect, now

MAX_PAGES = 30
MAX_BYTES = 40 * 1024 * 1024
PDF = "application/pdf"
# PDFium is not thread-safe, including across distinct documents.
pdf_lock = Lock()
processing = set()


def initialize(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS exam_papers(
      id TEXT PRIMARY KEY, library_id TEXT NOT NULL, title TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS exam_owner ON exam_papers(library_id,created_at);
    CREATE TABLE IF NOT EXISTS exam_files(
      id TEXT PRIMARY KEY, paper_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, content BLOB NOT NULL);
    CREATE INDEX IF NOT EXISTS exam_file_owner ON exam_files(paper_id);
    CREATE TABLE IF NOT EXISTS exam_pages(
      id TEXT PRIMARY KEY, paper_id TEXT NOT NULL, position INTEGER NOT NULL, file_id TEXT NOT NULL,
      file_page INTEGER NOT NULL, mode TEXT, transcript TEXT, notes TEXT, UNIQUE(paper_id,position));
    CREATE TABLE IF NOT EXISTS exam_questions(
      id TEXT PRIMARY KEY, page_id TEXT NOT NULL, ordinal INTEGER NOT NULL, question TEXT NOT NULL,
      mark TEXT NOT NULL DEFAULT '', UNIQUE(page_id,ordinal));
    """)


def private(response: Response, token=Depends(token_value)):
    response.headers["Cache-Control"] = "private, no-store"
    with connect() as db:
        return courses.library(db, token)


router = APIRouter(prefix="/api/exam-papers")


def require_paper(db, lid, pid):
    row = db.execute("SELECT id,title,created_at FROM exam_papers WHERE id=? AND library_id=?", (pid, lid)).fetchone()
    if not row:
        raise HTTPException(404, "这份试卷不存在或无权查看。")
    return dict(row)


def detail(db, lid, pid):
    paper = require_paper(db, lid, pid)
    pages = []
    for row in db.execute("""SELECT p.id,p.mode,p.transcript,p.notes,f.name,f.mime FROM exam_pages p
        JOIN exam_files f ON p.file_id=f.id WHERE p.paper_id=? ORDER BY p.position""", (pid,)):
        page = dict(row)
        page["page_notes"] = json.loads(page.pop("notes") or "[]")
        page["items"] = [dict(id=q["id"], mark=q["mark"], question=json.loads(q["question"]))
                         for q in db.execute("SELECT * FROM exam_questions WHERE page_id=? ORDER BY ordinal", (row["id"],))]
        pages.append(page)
    return dict(**paper, pages=pages)


@router.get("")
def papers(lid=Depends(private)):
    with connect() as db:
        return [dict(r) for r in db.execute("""SELECT e.id,e.title,e.created_at,
          COUNT(*) AS pages,COUNT(p.mode) AS done,
          SUM((SELECT COUNT(*) FROM exam_questions q WHERE q.page_id=p.id)) AS questions
          FROM exam_papers e JOIN exam_pages p ON p.paper_id=e.id
          WHERE e.library_id=? GROUP BY e.id ORDER BY e.created_at DESC""", (lid,))]


@router.get("/{pid}")
def get_paper(pid: str, lid=Depends(private)):
    with connect() as db:
        return detail(db, lid, pid)


def read_pdf(content, index=None):
    try:
        with pdf_lock, pdfium.PdfDocument(content) as doc:
            if not 1 <= len(doc) <= MAX_PAGES:
                raise HTTPException(422, f"PDF 需包含 1 至 {MAX_PAGES} 页，请拆分后上传。")
            if index is None:
                return len(doc)
            with closing(doc[index]) as page:
                width, height = page.get_size()
                if not all(math.isfinite(v) and 0 < v <= 100000 for v in (width, height)):
                    raise ValueError()
                with closing(page.render(scale=min(4, 2600 / max(width, height)))) as bitmap:
                    out = BytesIO()
                    bitmap.to_pil().convert("RGB").save(out, "JPEG", quality=93)
                    return out.getvalue()
    except (pdfium.PdfiumError, ValueError, IndexError, OSError, OverflowError):
        raise HTTPException(422, "无法读取 PDF，请检查文件是否损坏或加密。") from None


def validate(content):
    if content.startswith(b"%PDF-"):
        return PDF, read_pdf(content)
    try:
        with Image.open(BytesIO(content), formats=["JPEG", "PNG", "WEBP"]) as img:
            if img.width * img.height > 40_000_000:
                raise HTTPException(413, "图片像素过多，请缩小至 4000 万像素以内。")
            if len(content) > vision.MAX_IMAGE_BYTES:
                raise HTTPException(413, "单张图片不能超过 12 MB。")
            mime = img.get_format_mimetype()
            img.verify()
            if mime in vision.IMAGE_TYPES:
                return mime, 1
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        pass
    raise HTTPException(422, "文件损坏或格式不支持，请上传 PDF、JPG、PNG 或 WebP。")


async def uploads(request):
    # Bound the multipart envelope before spooling to disk.
    length = request.headers.get("content-length", "")
    if not length.isdecimal() or int(length) > MAX_BYTES + 65536:
        raise HTTPException(413, "请使用总计不超过 40 MB 的文件。")
    files = []
    async with request.form(max_files=MAX_PAGES, max_fields=0) as form:
        parts = form.getlist("files")
        if not parts or sum(f.size for f in parts) > MAX_BYTES:
            raise HTTPException(422, "请选择文件，每份试卷不超过 40 MB。")
        for f in parts:
            content = await f.read()
            mime, count = await run_in_threadpool(validate, content)
            if mime == PDF and len(parts) != 1:
                raise HTTPException(422, "每份试卷请上传一个 PDF 或多张图片。")
            name = (f.filename or "试卷").replace("\\", "/").split("/")[-1][:240]
            files.append((name, mime, content, count))
    return files


def insert_files(db, pid, files, start=0):
    for name, mime, content, count in files:
        fid = str(uuid4())
        db.execute("INSERT INTO exam_files VALUES(?,?,?,?,?)", (fid, pid, name, mime, content))
        for i in range(count):
            db.execute("INSERT INTO exam_pages(id,paper_id,position,file_id,file_page) VALUES(?,?,?,?,?)",
                       (str(uuid4()), pid, start, fid, i))
            start += 1


@router.post("", status_code=201)
async def create(request: Request, lid=Depends(private)):
    files = await uploads(request)
    pid = str(uuid4())
    with LOCK, connect() as db:
        db.execute("INSERT INTO exam_papers VALUES(?,?,?,?)", (pid, lid, files[0][0].rsplit(".", 1)[0] or "试卷", now()))
        insert_files(db, pid, files)
        return detail(db, lid, pid)


@router.post("/{pid}/images")
async def append(pid: str, request: Request, lid=Depends(private)):
    files = await uploads(request)
    with LOCK, connect() as db:
        require_paper(db, lid, pid)
        totals = db.execute("""SELECT COUNT(*),SUM(length(content)),MAX(mime=?) FROM exam_files
                               WHERE paper_id=?""", (PDF, pid)).fetchone()
        if totals[2] or any(f[1] == PDF for f in files):
            raise HTTPException(422, "只能向图片试卷追加图片。")
        if totals[0] + len(files) > MAX_PAGES or totals[1] + sum(len(f[2]) for f in files) > MAX_BYTES:
            raise HTTPException(413, "每份试卷限 30 页、40 MB。")
        start = db.execute("SELECT MAX(position)+1 FROM exam_pages WHERE paper_id=?", (pid,)).fetchone()[0]
        insert_files(db, pid, files, start)
        return detail(db, lid, pid)


def source(lid, pid, page_id):
    with connect() as db:
        require_paper(db, lid, pid)
        row = db.execute("""SELECT f.content,f.mime,f.name,p.file_page FROM exam_pages p
            JOIN exam_files f ON f.id=p.file_id WHERE p.paper_id=? AND p.id=?""", (pid, page_id)).fetchone()
        if not row:
            raise HTTPException(404, "找不到该页。")
        return row


def image(row):
    if row["mime"] == PDF:
        return read_pdf(row["content"], row["file_page"]), "image/jpeg"
    return row["content"], row["mime"]


@router.get("/{pid}/pages/{page_id}/file")
def file(pid: str, page_id: str, original: bool = False, lid=Depends(private)):
    row = source(lid, pid, page_id)
    headers = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}
    if original:
        headers["Content-Disposition"] = "attachment; filename*=UTF-8''" + quote(row["name"])
        return Response(row["content"], media_type=row["mime"], headers=headers)
    content, mime = image(row)
    return Response(content, media_type=mime, headers=headers)


def save_result(db, pid, page_id, mode, result):
    if not db.execute("""UPDATE exam_pages SET mode=?,transcript=?,notes=? WHERE id=? AND paper_id=?""",
                      (mode, result.transcript, json.dumps(result.page_notes), page_id, pid)).rowcount:
        raise HTTPException(404, "试卷已移除。")
    # Keep the same identity and research history when reading the same printed item again.
    old = {row["ordinal"]: row for row in db.execute(
        "SELECT id, ordinal, question FROM exam_questions WHERE page_id=?", (page_id,))}
    for i, q in enumerate(result.questions):
        if mode == "transcribe":
            q = vision.Question(**q.model_dump(), main_skill=None, supporting_skills=[], key_step=None,
                                solution_steps=[], answer=None, teaching_support=None)
        previous = old.pop(i, None)
        if previous:
            prior = json.loads(previous["question"])
            printed = q.model_dump(include=set(vision.PrintedQuestion.model_fields))
            if all(prior.get(k) == value for k, value in printed.items()):
                db.execute("UPDATE exam_questions SET question=? WHERE id=?", (q.model_dump_json(), previous["id"]))
                continue
            db.execute("DELETE FROM exam_questions WHERE id=?", (previous["id"],))
        db.execute("INSERT INTO exam_questions(id,page_id,ordinal,question) VALUES(?,?,?,?)",
                   (str(uuid4()), page_id, i, q.model_dump_json()))
    db.executemany("DELETE FROM exam_questions WHERE id=?", [(r["id"],) for r in old.values()])


@router.post("/{pid}/pages/{page_id}")
def process(pid: str, page_id: str, mode: Literal["analyze", "transcribe"], lid=Depends(private)):
    key = vision.deepseek_key()
    if not key:
        raise HTTPException(503, "原件已保存，请配置 DeepSeek 密钥后再处理。")
    with LOCK:
        if page_id in processing or not vision.SLOTS.acquire(blocking=False):
            raise HTTPException(429, "试卷正在处理中，请稍后刷新或重试。")
        processing.add(page_id)
    try:
        content, mime = image(source(lid, pid, page_id))
        with usage.scope(agent="exam_analysis", library_id=lid):
            result = exam_layout.read_page(content, mime, key, mode)
        with LOCK, connect() as db:
            require_paper(db, lid, pid)
            save_result(db, pid, page_id, mode, result)
            return detail(db, lid, pid)
    finally:
        with LOCK:
            processing.discard(page_id)
            vision.SLOTS.release()


class Mark(BaseModel):
    mark: Literal["", "known", "wrong", "guess", "unknown"]


@router.patch("/{pid}/questions/{qid}")
def mark_question(pid: str, qid: str, body: Mark, lid=Depends(private)):
    with LOCK, connect() as db:
        require_paper(db, lid, pid)
        if not db.execute("""UPDATE exam_questions SET mark=? WHERE id=? AND page_id IN
              (SELECT id FROM exam_pages WHERE paper_id=?)""", (body.mark, qid, pid)).rowcount:
            raise HTTPException(404, "题目已更新，请重新打开试卷。")
        return detail(db, lid, pid)


@router.delete("/{pid}")
def delete(pid: str, page_id: str | None = None, lid=Depends(private)):
    with LOCK, connect() as db:
        paper = detail(db, lid, pid)
        if page_id and (len(paper["pages"]) == 1 or paper["pages"][0]["mime"] == PDF):
            raise HTTPException(422, "请从本地试卷列表删除整份试卷。")
        for page in paper["pages"]:
            if page_id and page["id"] != page_id:
                continue
            db.execute("DELETE FROM exam_questions WHERE page_id=?", (page["id"],))
            db.execute("DELETE FROM exam_pages WHERE id=?", (page["id"],))
        db.execute("""DELETE FROM exam_files WHERE paper_id=? AND id NOT IN
                   (SELECT file_id FROM exam_pages WHERE paper_id=?)""", (pid, pid))
        if page_id:
            return detail(db, lid, pid)
        db.execute("DELETE FROM exam_papers WHERE id=?", (pid,))
        return {"deleted": True}
