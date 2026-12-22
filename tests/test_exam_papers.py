"""Run against a temporary library, with no external model calls."""
from io import BytesIO
from pathlib import Path
import json
import tempfile
import unittest
from unittest.mock import patch

from fastapi import HTTPException
from PIL import Image

from backend import exam_analysis as vision, exam_papers as papers, session_store as store


def sample(fmt="PDF"):
    buf = BytesIO()
    with Image.new("RGB", (320, 400), "white") as img:
        img.save(buf, fmt, **({"save_all": True, "append_images": [img]} if fmt == "PDF" else {}))
    return buf.getvalue()


class PaperTests(unittest.TestCase):
    def setUp(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(store, "DB_PATH", Path(temp)/"temp.sqlite3"))
        self.enterContext(patch.object(vision, "deepseek_key", return_value="test"))
        self.model = self.enterContext(patch.object(vision, "call_vision"))
        store.initialize()
        self.pdf = sample()
        with store.connect() as db:
            db.execute("INSERT INTO exam_papers VALUES('p','mine','期末','2026')")
            mime, count = papers.validate(self.pdf)
            papers.insert_files(db, "p", [("原卷.pdf", mime, self.pdf, count)])
        self.page = papers.get_paper("p", "mine")["pages"][0]["id"]

    def test_original_render_access_and_delete(self):
        self.assertEqual(papers.validate(self.pdf), ("application/pdf", 2))
        self.assertEqual(papers.file("p", self.page, True, "mine").body, self.pdf)
        self.assertTrue(papers.file("p", self.page, False, "mine").body.startswith(b"\xff\xd8"))
        self.assertEqual(papers.papers("theirs"), [])
        for f in (lambda: papers.get_paper("p", "theirs"),
                  lambda: papers.file("p", self.page, True, "theirs"),
                  lambda: papers.process("p", self.page, "analyze", "theirs"),
                  lambda: papers.delete("p", None, "theirs")):
            with self.assertRaises(HTTPException) as exc:
                f()
            self.assertEqual(exc.exception.status_code, 404)
        self.model.assert_not_called()
        papers.delete("p", None, "mine")
        with store.connect() as db:
            for table in ("exam_files", "exam_papers", "exam_pages", "exam_questions"):
                self.assertEqual(db.execute("SELECT COUNT(*) FROM "+table).fetchone()[0], 0)

    def test_saved_questions_and_failure_does_not_replace_them(self):
        question = dict(stem="求秩", number="1", figure=None, choices=[], missing_information=[])
        self.model.return_value = vision.PrintedPage(transcript="一、求秩", questions=[question], page_notes=[])
        page = papers.process("p", self.page, "transcribe", "mine")["pages"][0]
        self.assertIsNone(page["items"][0]["question"]["answer"])
        self.assertEqual(papers.papers("mine")[0]["done"], 1)
        self.assertEqual(papers.papers("mine")[0]["questions"], 1)
        self.model.return_value = vision.AnalyzedPage(transcript="一、求秩", questions=[
            dict(question, answer="2", main_skill="矩阵秩", supporting_skills=[], key_step=None,
                 solution_steps=[], teaching_support=None)], page_notes=[])
        new = papers.process("p", self.page, "analyze", "mine")["pages"][0]
        self.assertEqual(len(new["items"]), 1)
        item = new["items"][0]
        mark = papers.Mark(mark="wrong")
        with self.assertRaises(HTTPException):
            papers.mark_question("p", item["id"], mark, "theirs")
        papers.mark_question("p", item["id"], mark, "mine")
        self.model.side_effect = HTTPException(502, "test")
        with self.assertRaises(HTTPException):
            papers.process("p", self.page, "analyze", "mine")
        store.initialize()
        saved = papers.get_paper("p", "mine")["pages"][0]
        self.assertEqual(saved["items"][0]["mark"], "wrong")
        self.assertEqual(saved["items"][0]["question"]["answer"], "2")
        self.assertEqual(saved["transcript"], "一、求秩")
        papers.delete("p", None, "mine")
        with store.connect() as db:
            self.assertFalse(db.execute("SELECT * FROM exam_questions").fetchone())

    def test_invalid_files_and_limits(self):
        for data in (b"", b"%PDF-invalid", b"not an image"):
            with self.assertRaises(HTTPException):
                papers.validate(data)
        with patch.object(papers, "MAX_PAGES", 1), self.assertRaises(HTTPException):
            papers.validate(self.pdf)
        for fmt in ("JPEG", "PNG", "WEBP"):
            self.assertEqual(papers.validate(sample(fmt)), ("image/"+fmt.lower(), 1))

class LayoutTests(unittest.TestCase):
    def region(self, num):
        q = dict(number=str(num), stem="题目", choices=[], figure=None, missing_information=[])
        return vision.PrintedPage(transcript=f"第{num}题", questions=[q], page_notes=[])

    def raster(self, two_columns):
        from PIL import ImageDraw
        im = Image.new("RGB", (1200, 850) if two_columns else (850, 1200), "white")
        draw = ImageDraw.Draw(im)
        draw.rectangle((0, 30, 50, im.height-30), fill="black")
        if two_columns:
            draw.line((650, 55, 650, 780), fill="black")
        for y in range(80, im.height-80, 28):
            for x in range(90, 628 if two_columns else 760, 14):
                draw.rectangle((x, y, x+5, y+5), fill="black")
            if two_columns:
                draw.rectangle((670, y, 1120, y+5), fill="black")
        buf = BytesIO()
        im.save(buf, "PNG")
        return buf.getvalue()

    def test_provider_limit_distinguished_from_other_incomplete_responses(self):
        for reason in ("max_output_tokens", "other"):
            body = {"status": "incomplete", "incomplete_details": {"reason": reason}}
            with patch.object(vision.opener, "open", return_value=BytesIO(json.dumps(body).encode())), \
                    patch.object(vision.usage, "reserve_call"), self.assertRaises(HTTPException) as exc:
                vision.call_vision.__wrapped__(b"test", "image/jpeg", "test", mode="transcribe")
            self.assertEqual(isinstance(exc.exception, vision.OutputLimit), reason == "max_output_tokens")

    def test_split_and_merge_columns(self):
        with patch.object(vision, "call_vision", side_effect=[self.region(1), self.region(2)]) as call:
            result = papers.exam_layout.read_page(self.raster(True), "image/png", "test", "transcribe")
        self.assertEqual(call.call_count, 2)
        self.assertEqual([c.kwargs["region"] for c in call.call_args_list], ["左栏", "右栏"])
        self.assertEqual([q.number for q in result.questions], ["1", "2"])
        self.assertEqual(result.transcript, "第1题\n\n第2题")
        self.assertIn("左右两栏", result.page_notes[0])

    def test_truncation_retries_once_and_preserves_order(self):
        with patch.object(vision, "call_vision", side_effect=[vision.OutputLimit(), self.region(1), self.region(2)]) as call:
            result = papers.exam_layout.read_page(self.raster(False), "image/png", "test", "transcribe")
        self.assertEqual(call.call_count, 3)
        self.assertEqual([q.number for q in result.questions], ["1", "2"])
        self.assertIn("分段", result.page_notes[0])

    def test_retry_is_bounded_and_never_returns_partial_page(self):
        with patch.object(vision, "call_vision", side_effect=[vision.OutputLimit(), self.region(1), vision.OutputLimit()]) as call:
            with self.assertRaises(vision.OutputLimit):
                papers.exam_layout.read_page(self.raster(False), "image/png", "test", "transcribe")
        self.assertEqual(call.call_count, 3)
        with patch.object(vision, "call_vision", side_effect=HTTPException(429, "限流")) as call:
            with self.assertRaises(HTTPException):
                papers.exam_layout.read_page(self.raster(False), "image/png", "test", "transcribe")
        call.assert_called_once()
