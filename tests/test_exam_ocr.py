import asyncio
import io
import json
import os
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

from fastapi import HTTPException, Request, Response

from backend import exam_ocr, exam_ocr_cloud as cloud


def json_reply(value):
    return io.BytesIO(json.dumps(value).encode())


class ExamOcrTests(unittest.TestCase):
    def test_deepseek_multipart_and_partial_result(self):
        payload = {
            "pages": [{
                "text": "<｜ref｜>text<｜/ref｜><｜box｜>[[1, 2, 3, 4]]<｜/box｜>第 1 题：x = -3",
                "finish_reason": "length",
            }],
        }
        with patch.dict(os.environ, {"DEEPSEEK_API_KEY": "fixture-key"}), patch.object(
            cloud.opener, "open", return_value=json_reply(payload),
        ) as send:
            text, warning = cloud.deepseek_transcribe(b"test-image", "image/png")

        request = send.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.deepseek.com/v1/tools/ocr")
        self.assertEqual(request.get_header("Authorization"), "Bearer fixture-key")
        self.assertIn(b'name="purpose"\r\n\r\nrich_layout_recognition', request.data)
        self.assertIn(b'filename="exam.png"', request.data)
        self.assertEqual(text, "第 1 题：x = -3")
        self.assertIn("不完整", warning)

    def test_deepseek_collapses_repeated_formula_without_claiming_full_result(self):
        formula = "$b^2-4ac>0$"
        prefix = "1. 有两个不同的实根，判别式满足 "
        repeated = "; ".join([formula] * 30)
        payload = {"pages": [{"text": prefix + repeated + "; $b^2-4ac>0", "finish_reason": "length"}]}
        with patch.dict(os.environ, {"DEEPSEEK_API_KEY": "fixture-key"}), patch.object(
            cloud.opener, "open", return_value=json_reply(payload),
        ):
            text, warning = cloud.deepseek_transcribe(b"test-image", "image/png")

        self.assertEqual(text, prefix + formula)
        self.assertIn("达到长度上限", warning)
        self.assertIn("已折叠重复", warning)

    def test_deepseek_preserves_small_repetitions_and_text_after_a_loop(self):
        formula = "$b^2-4ac>0$"
        ordinary = f"第 1 题：{formula}\n第 2 题：{formula}; {formula}"
        self.assertEqual(cloud.collapse_formula_loops(ordinary), (ordinary, False))
        prefix = ordinary + "\n第 3 题："
        loop = prefix + "；".join([formula] * 8) + "\n下一题"
        self.assertEqual(cloud.collapse_formula_loops(loop), (prefix + formula + "\n下一题", True))

    def test_baidu_exam_requests_mixed_text_and_preserves_formula_and_arithmetic(self):
        payload = {
            "words_result": [{"words": "题目：$x^2$"}, {"words": "学生答案：-4"}],
            "long_division": [{"words": [{"word": "12"}, {"word": "÷ 3"}, {"word": "4"}]}],
        }
        with patch.object(cloud, "baidu_access_token", return_value="fixture-token"), patch.object(
            cloud.opener, "open", return_value=json_reply(payload),
        ) as send:
            text, _ = cloud.baidu_exam_transcribe(b"test-image", "image/png")

        request = send.call_args.args[0]
        self.assertEqual(parse_qs(urlsplit(request.full_url).query)["access_token"], ["fixture-token"])
        form = parse_qs(request.data.decode())
        self.assertEqual(form["words_type"], ["handprint_mix"])
        self.assertEqual(form["recg_formula"], ["true"])
        self.assertEqual(form["recg_long_division"], ["true"])
        self.assertEqual(text, "题目：$x^2$\n学生答案：-4\n\n【手写竖式】\n12\n÷ 3\n4")

    def test_baidu_exam_reads_line_objects_when_combined_result_is_absent(self):
        payload = {
            "results": [{"words": {"word": "第二题"}}, {"words": [{"word": "解：x = 3"}]}],
            "formula_result": [{"form_words": "x^2"}],
        }
        with patch.object(cloud, "baidu_access_token", return_value="fixture-token"), patch.object(
            cloud.opener, "open", return_value=json_reply(payload),
        ):
            text, _ = cloud.baidu_exam_transcribe(b"test-image", "image/jpeg")
        self.assertEqual(text, "第二题\n解：x = 3\n\n【识别到的公式】\nx^2")

    def test_paddle_submits_polls_and_downloads_without_credentials(self):
        result_url = "https://fixture.bj.bcebos.com/private/result.json?signature=example"
        responses = [
            json_reply({"error_code": 0, "result": {"task_id": "task-1"}}),
            json_reply({"error_code": 0, "result": {"status": "pending"}}),
            json_reply({"error_code": 0, "result": {"status": "success", "parse_result_url": result_url}}),
            json_reply({"pages": [{"text": "试卷文字\n$2x = 6$"}]}),
        ]
        with patch.dict(os.environ, {"BAIDU_PADDLEOCR_API_KEY": "fixture-key"}), patch.object(
            cloud.opener, "open", side_effect=responses,
        ) as send, patch.object(cloud, "sleep"):
            text, warning = cloud.paddle_transcribe(b"test-image", "image/png")

        submit, waiting, complete, download = (call.args[0] for call in send.call_args_list)
        self.assertEqual(submit.full_url, cloud.PADDLE_TASK)
        self.assertEqual(submit.get_header("Authorization"), "Bearer fixture-key")
        self.assertEqual(parse_qs(submit.data.decode())["file_name"], ["exam.png"])
        self.assertEqual(waiting.full_url, cloud.PADDLE_TASK + "/query")
        self.assertEqual(parse_qs(complete.data.decode())["task_id"], ["task-1"])
        self.assertEqual(download.full_url, result_url)
        self.assertIsNone(download.get_header("Authorization"))
        self.assertEqual(text, "试卷文字\n$2x = 6$")
        self.assertIsNone(warning)

    def test_paddle_rejects_invalid_download_host(self):
        for url in ("http://example.bcebos.com/file", "https://example.bcebos.com.evil.test/file"):
            with self.subTest(url=url), self.assertRaises(HTTPException):
                cloud.safe_paddle_download(url)

    def test_upstream_error_does_not_expose_the_request_url(self):
        error = HTTPError("https://example.test?secret=private", 401, "secret", None, None)
        with patch.object(cloud.opener, "open", side_effect=error):
            with self.assertRaises(HTTPException) as caught:
                cloud.baidu_access_token()
        self.assertEqual(caught.exception.status_code, 502)
        self.assertNotIn("secret", caught.exception.detail)

    def test_configured_engine_gets_the_image_only_on_explicit_selection(self):
        image = b"\x89PNG\r\n\x1a\nfixture-image"

        async def receive():
            return {"type": "http.request", "body": image}

        scope = {"type": "http", "headers": [(b"content-type", b"image/png")]}
        engines = {
            "vision": exam_ocr.Engine("Vision", lambda: True, lambda *_: ("local", None)),
            "deepseek": exam_ocr.Engine("DeepSeek", lambda: True, lambda *_: ("cloud", None)),
        }
        with patch.dict(exam_ocr.ENGINES, engines):
            local = asyncio.run(exam_ocr.recognize(Request(scope, receive), Response()))
            remote = asyncio.run(exam_ocr.recognize(Request(scope, receive), Response(), "deepseek"))
        self.assertEqual(local["text"], "local")
        self.assertEqual(remote["text"], "cloud")
