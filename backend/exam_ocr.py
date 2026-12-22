"""Transcribe one exam page with a selected OCR engine."""

from dataclasses import dataclass
import hashlib
from pathlib import Path
import platform
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import BoundedSemaphore, Lock
from typing import Callable

from fastapi import APIRouter, HTTPException, Request, Response
from starlette.concurrency import run_in_threadpool

from .exam_ocr_cloud import (
    IMAGE_EXTENSIONS, baidu_exam_transcribe, baidu_keys, deepseek_key,
    deepseek_transcribe, paddle_key, paddle_transcribe,
)
from .tutor import ROOT

router = APIRouter(prefix="/api/exam-ocr")
MAX_IMAGE_BYTES = 12 * 1024 * 1024
SWIFT_SOURCE = Path(__file__).with_name("exam_vision.swift")
BUILD_LOCK = Lock()
OCR_SLOTS = BoundedSemaphore(2)


def vision_available():
    version = platform.mac_ver()[0].partition(".")[0]
    return sys.platform == "darwin" and version.isdecimal() and int(version) >= 26


def vision_executable():
    if not vision_available():
        raise HTTPException(503, "本地试卷识别需要 macOS 26 或更新版本。")
    version = hashlib.sha256(SWIFT_SOURCE.read_bytes()).hexdigest()[:16]
    cache = ROOT / "data" / "exam_ocr"
    executable = cache / f"vision-{version}"
    with BUILD_LOCK:
        if executable.is_file():
            return executable
        try:
            cache.mkdir(parents=True, exist_ok=True)
            with TemporaryDirectory(dir=cache) as temp:
                candidate = Path(temp) / "vision"
                subprocess.run(
                    ["/usr/bin/xcrun", "swiftc", "-parse-as-library", "-module-cache-path", str(cache / "modules"),
                     str(SWIFT_SOURCE), "-o", str(candidate)],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    timeout=120, check=True,
                )
                candidate.replace(executable)
        except (OSError, subprocess.SubprocessError):
            raise HTTPException(
                503, "无法启动本机 OCR。请确认已安装支持 macOS 26 SDK 的 Xcode 或命令行工具。"
            ) from None
    return executable


def vision_transcribe(image: bytearray, _image_type: str):
    executable = vision_executable()
    try:
        result = subprocess.run(
            [str(executable)], input=image, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, timeout=60,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(504, "识别超时，请用较小的图片重试。") from None
    except OSError:
        raise HTTPException(503, "本机 OCR 暂时无法启动，请重试。") from None
    if result.returncode == 2:
        raise HTTPException(422, "图片无法读取，或尺寸超过 4800 万像素。")
    if result.returncode != 0:
        raise HTTPException(502, "本机 OCR 识别失败，请更换图片后重试。")
    return result.stdout.decode("utf-8"), None


@dataclass(frozen=True)
class Engine:
    label: str
    available: Callable[[], bool]
    transcribe: Callable[[bytearray, str], tuple[str, str | None]]
    limit: int = MAX_IMAGE_BYTES
    webp: bool = True


ENGINES = {
    "vision": Engine("Apple Vision（本机）", vision_available, vision_transcribe),
    "deepseek": Engine("DeepSeek OCR", lambda: bool(deepseek_key()), deepseek_transcribe),
    "baidu-exam": Engine("百度试卷分析与识别", lambda: all(baidu_keys()), baidu_exam_transcribe, webp=False),
    "paddle-vl": Engine("百度 PaddleOCR-VL 1.8", lambda: bool(paddle_key()), paddle_transcribe, 10_000_000, False),
}


@router.get("/engines")
def list_engines(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return [
        {"id": name, "label": engine.label, "available": engine.available(), "cloud": name != "vision"}
        for name, engine in ENGINES.items()
    ]


def matches_image_type(image, image_type):
    if image_type == "image/jpeg":
        return image.startswith(b"\xff\xd8\xff")
    if image_type == "image/png":
        return image.startswith(b"\x89PNG\r\n\x1a\n")
    return image.startswith(b"RIFF") and image[8:12] == b"WEBP"


@router.post("")
async def recognize(request: Request, response: Response, engine: str = "vision"):
    selected = ENGINES.get(engine)
    if selected is None:
        raise HTTPException(400, "未知的识别引擎。")
    if not selected.available():
        detail = "本地试卷识别需要 macOS 26 或更新版本。" if engine == "vision" else "此云端 OCR 尚未配置密钥。"
        raise HTTPException(503, detail)
    image_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if image_type not in IMAGE_EXTENSIONS:
        raise HTTPException(415, "请上传 JPG、PNG 或 WebP 图片。")
    if image_type == "image/webp" and not selected.webp:
        raise HTTPException(415, "此引擎支持 JPG、PNG，请转换图片格式后重试。")
    if not OCR_SLOTS.acquire(blocking=False):
        raise HTTPException(429, "正在识别其他图片，请稍后重试。")
    try:
        image = bytearray()
        async for chunk in request.stream():
            if len(image) + len(chunk) > selected.limit:
                raise HTTPException(413, "单张图片超过所选引擎的大小限制。")
            image.extend(chunk)
        if not matches_image_type(image, image_type):
            raise HTTPException(422, "文件内容与图片格式不符，请重新选择。")
        text, warning = await run_in_threadpool(selected.transcribe, image, image_type)
    finally:
        OCR_SLOTS.release()
    text = text.strip()
    if not text:
        raise HTTPException(422, "没有识别到文字，请用清晰、完整的试卷照片重试。")
    response.headers["Cache-Control"] = "no-store"
    return {"text": text, "warning": warning}
