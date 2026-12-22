"""Cloud OCR adapters for photographed exam pages."""

import base64
import json
import os
import re
from threading import Lock
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import uuid4

from fastapi import HTTPException

BAIDU = "https://aip.baidubce.com"
PADDLE_TASK = f"{BAIDU}/rest/2.0/brain/online/v2/paddle-vl-parser/task"
FORM = "application/x-www-form-urlencoded"
MAX_RESPONSE = 4 * 1024 * 1024
IMAGE_EXTENSIONS = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}

TOKEN_LOCK = Lock()
_baidu_token = ""
_baidu_expiry = 0.0


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


opener = build_opener(NoRedirect())


def deepseek_key():
    key = os.getenv("DEEPSEEK_API_KEY", "").strip()
    if not key and urlsplit(os.getenv("AI_API_URL", "")).hostname == "api.deepseek.com":
        return os.getenv("AI_API_KEY", "").strip()
    return key


def baidu_keys():
    return os.getenv("BAIDU_OCR_API_KEY", "").strip(), os.getenv("BAIDU_OCR_SECRET_KEY", "").strip()


def paddle_key():
    return os.getenv("BAIDU_PADDLEOCR_API_KEY", "").strip()


def read_response(request, *, timeout):
    try:
        with opener.open(request, timeout=timeout) as response:
            data = response.read(MAX_RESPONSE + 1)
    except HTTPError as exc:
        if exc.code in (401, 403):
            raise HTTPException(502, "云端 OCR 拒绝鉴权，请检查密钥和服务权限。") from None
        if exc.code == 402:
            raise HTTPException(502, "云端 OCR 余额或额度不足。") from None
        if exc.code == 429:
            raise HTTPException(429, "云端 OCR 请求过多，请稍后重试。") from None
        if exc.code == 413:
            raise HTTPException(413, "图片超过所选引擎的大小限制。") from None
        if exc.code in (408, 504):
            raise HTTPException(504, "云端 OCR 处理超时，请稍后重试。") from None
        raise HTTPException(502, "云端 OCR 未能处理图片，请检查图片或稍后重试。") from None
    except TimeoutError:
        raise HTTPException(504, "云端 OCR 处理超时，请稍后重试。") from None
    except URLError as exc:
        if isinstance(exc.reason, TimeoutError):
            raise HTTPException(504, "云端 OCR 连接超时，请稍后重试。") from None
        raise HTTPException(502, "无法连接云端 OCR，请稍后重试。") from None
    except OSError:
        raise HTTPException(502, "云端 OCR 连接中断，请稍后重试。") from None
    if len(data) > MAX_RESPONSE:
        raise HTTPException(502, "云端 OCR 返回数据过大，请分开上传或裁切图片。")
    return data


def invalid_response():
    return HTTPException(502, "云端 OCR 返回格式异常，请稍后重试。")


def json_response(request, *, timeout=45):
    try:
        data = json.loads(read_response(request, timeout=timeout))
    except (UnicodeDecodeError, ValueError):
        raise invalid_response() from None
    if not isinstance(data, dict):
        raise invalid_response()
    return data


def baidu_response(request, *, timeout=45):
    response = json_response(request, timeout=timeout)
    code = response.get("error_code", 0)
    if code in (6, 110, 111):
        raise HTTPException(502, "百度 OCR 鉴权失败，请检查密钥及接口权限。")
    if code in (17, 18, 19):
        raise HTTPException(429, "百度 OCR 额度不足或请求过多。")
    if code == 216202:
        raise HTTPException(413, "图片超过百度 OCR 支持的大小或尺寸。")
    if code or response.get("error"):
        raise HTTPException(502, "百度 OCR 未能完成识别，请检查服务配置或稍后重试。")
    return response


def form_request(url, fields, *, bearer=None):
    headers = {"Content-Type": FORM}
    if bearer:
        headers["Authorization"] = f"Bearer {bearer}"
    return Request(url, data=urlencode(fields).encode(), headers=headers)


def baidu_access_token():
    global _baidu_token, _baidu_expiry
    with TOKEN_LOCK:
        if monotonic() < _baidu_expiry:
            return _baidu_token
        api_key, secret_key = baidu_keys()
        query = urlencode({"grant_type": "client_credentials", "client_id": api_key, "client_secret": secret_key})
        request = Request(f"{BAIDU}/oauth/2.0/token?{query}", data=b"")
        response = baidu_response(request, timeout=15)
        token, expires = response.get("access_token"), response.get("expires_in")
        if not isinstance(token, str) or not token.strip():
            raise HTTPException(502, "百度 OCR 无法取得访问令牌，请检查 API Key 和 Secret Key。")
        _baidu_token = token
        _baidu_expiry = monotonic() + max(0, expires - 60) if type(expires) is int else 0
        return token


FORMULA_SEPARATOR = " \t\r\n;；,，"
REPEATING_FORMULA = re.compile(
    r"(?P<formula>(?<!\$)\$(?!\$)[^$\r\n]{1,240}\$(?!\$))"
    r"(?:[ \t\r\n;；,，]*(?P=formula)){7,}"
)


def collapse_formula_loops(text):
    """Keep one occurrence from long runs of the same adjacent inline formula."""
    parts = []
    cursor = 0
    formula = ""
    for run in REPEATING_FORMULA.finditer(text):
        formula = run.group("formula")
        parts.extend((text[cursor:run.start()], formula))
        cursor = run.end()
    if not parts:
        return text, False
    tail = text[cursor:].strip(FORMULA_SEPARATOR)
    # When generation stops mid-loop, the final copy may be cut off inside LaTeX.
    if tail and not formula.startswith(tail):
        parts.append(text[cursor:])
    return "".join(parts), True


def deepseek_transcribe(image, image_type):
    boundary = uuid4().hex
    filename = f"exam.{IMAGE_EXTENSIONS[image_type]}"
    start = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="purpose"\r\n\r\n'
        f'rich_layout_recognition\r\n--{boundary}\r\n'
        f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
        f'Content-Type: {image_type}\r\n\r\n'
    ).encode()
    request = Request(
        "https://api.deepseek.com/v1/tools/ocr",
        data=b"".join([start, image, f"\r\n--{boundary}--\r\n".encode()]),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}", "Authorization": f"Bearer {deepseek_key()}"},
    )
    data = json_response(request, timeout=185)
    pages = data.get("pages")
    if not isinstance(pages, list) or len(pages) != 1 or not isinstance(pages[0], dict):
        raise invalid_response()
    page = pages[0]
    text = page.get("text")
    if not isinstance(text, str):
        raise invalid_response()
    # Remove only documented layout markup. Leave the transcription and formulas as returned.
    text = re.sub(r"<[｜|]ref[｜|]>[^\r\n]*?<[｜|]/ref[｜|]>[ \t]*", "", text)
    text = re.sub(r"<[｜|]box[｜|]>[\s\d,\[\].-]*<[｜|]/box[｜|]>[ \t]*", "", text)
    text, repeated = collapse_formula_loops(text)
    truncated = page.get("finish_reason") == "length"
    warning = None
    if truncated and repeated:
        warning = "DeepSeek 输出重复公式后达到长度上限。已折叠重复，本页文字可能不完整。"
    elif truncated:
        warning = "DeepSeek 输出达到长度上限，本页文字可能不完整。"
    elif repeated:
        warning = "DeepSeek 返回连续重复的公式，已折叠重复，请对照原图核对。"
    return text, warning


def baidu_rows(rows):
    return rows if isinstance(rows, list) else [rows] if isinstance(rows, dict) else []


def baidu_exam_transcribe(image, _image_type):
    fields = {
        "image": base64.b64encode(image).decode(),
        "language_type": "CHN_ENG",
        "words_type": "handprint_mix",
        "detect_direction": "true",
        "layout_analysis": "true",
        "recg_formula": "true",
        "recg_long_division": "true",
    }
    request = form_request(f"{BAIDU}/rest/2.0/ocr/v1/doc_analysis", fields)
    if len(request.data) > 10_000_000:
        raise HTTPException(413, "这张图编码后超过百度试卷识别的上限，请缩小图片或改用 JPG。")
    token = baidu_access_token()
    query = urlencode({"access_token": token})
    request = Request(f"{request.full_url}?{query}", data=request.data, headers=request.headers)
    data = baidu_response(request)
    merged = data.get("words_result") or []
    lines = [line["words"] for line in baidu_rows(merged) if isinstance(line, dict) and isinstance(line.get("words"), str)]
    if not lines:
        lines = [
            line["word"] for block in baidu_rows(data.get("results")) if isinstance(block, dict)
            for line in baidu_rows(block.get("words"))
            if isinstance(line, dict) and isinstance(line.get("word"), str)
        ]
        formulas = [
            item["form_words"] for item in baidu_rows(data.get("formula_result"))
            if isinstance(item, dict) and isinstance(item.get("form_words"), str)
        ]
        if formulas:
            lines.extend(["", "【识别到的公式】", *formulas])
    text = "\n".join(lines).strip()
    # Separate structured vertical calculations to retain line breaks from the provider.
    for calculation in baidu_rows(data.get("long_division")):
        if not isinstance(calculation, dict):
            continue
        rows = baidu_rows(calculation.get("words"))
        vertical = "\n".join(row["word"] for row in rows if isinstance(row, dict) and isinstance(row.get("word"), str))
        if vertical and vertical not in text:
            text += ("\n\n" if text else "") + "【手写竖式】\n" + vertical
    return text, None


def safe_paddle_download(url):
    if not isinstance(url, str):
        raise invalid_response()
    try:
        target = urlsplit(url)
        valid = (
            target.scheme == "https" and target.hostname
            and (target.hostname == "bcebos.com" or target.hostname.endswith(".bcebos.com"))
            and target.port in (443, None) and target.username is None and target.password is None
        )
    except ValueError:
        valid = False
    if not valid:
        raise invalid_response()
    return Request(url)


def paddle_transcribe(image, image_type):
    key = paddle_key()
    task_request = form_request(PADDLE_TASK, {
        "file_data": base64.b64encode(image).decode(),
        "file_name": f"exam.{IMAGE_EXTENSIONS[image_type]}",
        "unwarp": "true",
    }, bearer=key)
    created = baidu_response(task_request).get("result")
    task_id = created.get("task_id") if isinstance(created, dict) else None
    if not isinstance(task_id, str) or not task_id:
        raise invalid_response()
    query = form_request(f"{PADDLE_TASK}/query", {"task_id": task_id}, bearer=key)
    deadline = monotonic() + 90
    while (remaining := deadline - monotonic()) > 0:
        result = baidu_response(query, timeout=min(remaining, 15)).get("result")
        if not isinstance(result, dict):
            raise invalid_response()
        status = result.get("status")
        if status == "success":
            # The signed BOS URL is fetched without passing API credentials.
            response = json_response(safe_paddle_download(result.get("parse_result_url")), timeout=20)
            pages = response.get("pages")
            if not isinstance(pages, list) or not pages or any(
                not isinstance(page, dict) or not isinstance(page.get("text"), str) for page in pages
            ):
                raise invalid_response()
            return "\n\n".join(page["text"] for page in pages), None
        if status == "failed":
            raise HTTPException(502, "PaddleOCR-VL 解析失败，请检查图片格式、尺寸和服务额度。")
        if status not in ("pending", "running"):
            raise invalid_response()
        sleep(min(2, max(0, deadline - monotonic())))
    raise HTTPException(504, "PaddleOCR-VL 等待超时，请稍后重试。")
