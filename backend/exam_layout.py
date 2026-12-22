"""Find separate printed columns before asking vision to transcribe a dense exam."""
from io import BytesIO
from itertools import groupby

from PIL import Image, ImageOps

from . import exam_analysis as vision


def projection(image, vertical):
    probe = image.convert("L")
    probe.thumbnail((1200, 1200))
    size = (probe.width, 1) if vertical else (1, probe.height)
    ink = probe.point(lambda v: 255 if v < 180 else 0)
    if not vertical:
        # Scan shadows and column dividers can otherwise fill every blank row.
        columns = ink.resize((probe.width, 1), Image.Resampling.BOX).tobytes()
        for x, density in enumerate(columns):
            if density >= 110:
                ink.paste(0, (x, 0, x+1, probe.height))
    return ink.resize(size, Image.Resampling.BOX).tobytes()


def column_cut(image):
    # Restrict proactive splitting to landscape spreads. Ignore dark scanner
    # borders and a thin binding rule, but require text on both sides.
    if image.width < 1.2 * image.height or image.width < 700:
        return None
    ink = projection(image, True)
    w = len(ink)
    gaps = []
    for empty, group in groupby(range(w), lambda x: ink[x] <= 2 or ink[x] >= 128):
        if not empty:
            continue
        xs = list(group)
        mid = (xs[0] + xs[-1]) // 2
        if not .36*w < mid < .65*w or len(xs) < .012*w:
            continue
        rules = [x for x in xs if ink[x] >= 128]
        if len(rules) > 4 or (not rules and len(xs) < .026*w):
            continue
        if any(sum(2 < v < 128 for v in side) < .14*w for side in (ink[:xs[0]], ink[xs[-1]+1:])):
            continue
        gaps.append((bool(rules), len(xs), mid))
    return round(max(gaps)[2] * image.width / w) if gaps else None


def row_cut(image):
    ink = projection(image, False)
    h = len(ink)
    gaps = []
    for blank, group in groupby(range(h), lambda y: ink[y] <= 2):
        if not blank:
            continue
        ys = list(group)
        mid = (ys[0] + ys[-1]) // 2
        if .28*h < mid < .72*h and len(ys) >= 4 and all(
                sum(2 < v < 128 for v in side) > .04*h for side in (ink[:ys[0]], ink[ys[-1]+1:])):
            gaps.append((len(ys), mid))
    return round(max(gaps)[1] * image.height / h) if gaps else None


def parts(image, cut, vertical):
    w, h = image.size
    boxes = ((0, 0, cut, h), (cut, 0, w, h)) if vertical else ((0, 0, w, cut), (0, cut, w, h))
    for box in boxes:
        buf = BytesIO()
        image.crop(box).save(buf, "JPEG", quality=95)
        yield buf.getvalue(), "image/jpeg"


def read_page(content, mime, key, mode):
    def read(data, kind, label):
        result = vision.call_vision(data, kind, key, model="deepseek-flash", mode=mode, region=label)
        if label:
            result.page_notes = [f"【{label}】{note}" for note in result.page_notes]
        return result

    def prepare(data):
        with Image.open(BytesIO(data)) as img:
            img.draft("RGB", (1800, 1800))
            img.thumbnail((3400, 3400))
            img = ImageOps.exif_transpose(img)
            if img.has_transparency_data:
                bg = Image.new("RGB", img.size, "white")
                bg.paste(img, mask=img.convert("RGBA").getchannel("A"))
                return bg
            return img.convert("RGB")

    with Image.open(BytesIO(content)) as original:
        landscape = original.width >= original.height * 1.2
    image = prepare(content) if landscape else None
    split = column_cut(image) if image else None
    regions = parts(image, split, True) if split else [(content, mime)]
    results = []
    notes = []
    for index, (data, kind) in enumerate(regions):
        label = ("左栏", "右栏")[index] if split else ""
        try:
            results.append(read(data, kind, label))
        except vision.OutputLimit:
            # One bounded retry per half. Never commit a truncated JSON response
            # or a partial set of regions, and never retry auth/billing errors.
            region = prepare(data)
            cut = row_cut(region)
            if not cut:
                raise
            for section, (chunk, fmt) in enumerate(parts(region, cut, False)):
                results.append(read(chunk, fmt, label + ("上半段", "下半段")[section]))
            notes.append("本页因输出过长已按空白行分段，请核对分段处的题干与选项。")
    if len(results) == 1:
        return results[0]
    if split:
        notes.append("本页已按左右两栏转录，请核对跨栏内容。")
    for result in results:
        notes.extend(result.page_notes)
    return type(results[0])(
        transcript="\n\n".join(r.transcript.strip() for r in results if r.transcript.strip()),
        questions=[q for result in results for q in result.questions],
        page_notes=list(dict.fromkeys(notes)),
    )
