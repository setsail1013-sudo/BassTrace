"""Read text and image chord charts locally, retaining their top-left coordinates."""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
from contextlib import closing
from functools import lru_cache
from pathlib import Path
from threading import Lock

import pypdfium2 as pdfium

from .chord_chart import Glyph, layout_items
from .chord_image import recover_chord_glyphs
from .models import normalize_chord_symbol, valid_chord_symbol

MAX_PAGES = 30
MAX_GLYPHS = 20000
# PDFium is not thread safe, including calls operating on different documents.
_PDF_LOCK = Lock()
_WINDOWS_SCRIPT = Path(__file__).with_name("windows_chart_ocr.ps1")


class ChartToolError(Exception):
    def __init__(self, detail: str):
        super().__init__(detail)
        self.detail = detail


class ChartReadError(Exception):
    def __init__(self, detail: str):
        super().__init__(detail)
        self.detail = detail


def _quiet() -> int:
    return subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0


def _windows_command() -> list[str]:
    shell = shutil.which("powershell.exe") if os.name == "nt" else None
    return [shell, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(_WINDOWS_SCRIPT)] if shell else []


@lru_cache(maxsize=1)
def _windows_available() -> bool:
    command = _windows_command()
    if not command:
        return False
    try:
        probe = subprocess.run([*command, "-Probe"], capture_output=True, timeout=10, creationflags=_quiet())
        return probe.returncode == 0 and probe.stdout.strip() == b"OK"
    except (OSError, subprocess.TimeoutExpired):
        return False


@lru_cache(maxsize=8)
def _languages(binary: str) -> set[str]:
    try:
        listing = subprocess.run([binary, "--list-langs"], capture_output=True, timeout=15, creationflags=_quiet())
        return set(listing.stdout.decode("utf-8", "replace").splitlines()) if listing.returncode == 0 else set()
    except (OSError, subprocess.TimeoutExpired):
        return set()


def _tesseract() -> str | None:
    configured = os.environ.get("BASSCHART_TESSERACT", "").strip()
    if configured:
        return configured if Path(configured).is_file() else None
    return shutil.which("tesseract")


def missing_tools() -> list[str]:
    binary = _tesseract()
    if _windows_available() or (binary and "chi_sim" in _languages(binary)):
        return []
    return ["Windows 中文文字识别，或安装含 chi_sim 语言包的 Tesseract OCR"]


def capabilities() -> dict:
    missing = missing_tools()
    return {"available": True, "ocrAvailable": not missing, "reason": "、".join(missing)}


def _text_boxes(page, number: int) -> list[Glyph]:
    if page.get_rotation() != 0:
        # A rotated page needs the same display transform on text and graphics.
        return []
    left, _, _, top = page.get_bbox()
    with closing(page.get_textpage()) as text:
        count = text.count_chars()
        if count > MAX_GLYPHS:
            raise ChartReadError("和弦谱文字过多，请分段导入。")
        glyphs: list[Glyph] = []
        latin: list[Glyph] = []

        def flush() -> None:
            if latin:
                glyphs.append(Glyph("".join(g.text for g in latin), min(g.x0 for g in latin), min(g.y0 for g in latin),
                                    max(g.x1 for g in latin), max(g.y1 for g in latin), number))
                latin.clear()

        for i in range(count):
            char = text.get_text_range(i, 1)
            if not char.strip() or char == "\ufffd":
                flush()
                continue
            x0, y0, x1, y1 = text.get_charbox(i)
            if x1 <= x0 or y1 <= y0:
                continue
            glyph = Glyph(char, x0 - left, top - y1, x1 - left, top - y0, number)
            if re.fullmatch(r"[A-Za-z0-9#♯♭/()+°øΔ−-]", char):
                if latin:
                    prev = latin[-1]
                    h = max(prev.y1 - prev.y0, glyph.y1 - glyph.y0)
                    if glyph.x0 < prev.x0 or glyph.x0 - prev.x1 > h * 0.35 or abs(glyph.y1 - prev.y1) > h * 0.5:
                        flush()
                latin.append(glyph)
            else:
                flush()
                glyphs.append(glyph)
        flush()
    return glyphs


def _needs_ocr(page, glyphs: list[Glyph]) -> bool:
    """An extractable title, tuning or watermark can sit above a flattened score."""
    if page.get_rotation() and not glyphs:
        return True
    left, bottom, right, top = page.get_bbox()
    width, height = right - left, top - bottom
    if min(width, height) <= 0:
        raise ChartReadError("和弦谱页面尺寸无效。")
    body_paths = 0
    for obj in page.get_objects(filter=[pdfium.raw.FPDF_PAGEOBJ_IMAGE, pdfium.raw.FPDF_PAGEOBJ_PATH]):
        x0, y0, x1, y1 = obj.get_bounds()
        # A small logo, rule, page number or footer doesn't require OCR.
        if y1 < bottom + .055 * height or y0 > top - .055 * height or x1 <= x0 or y1 <= y0:
            continue
        area = (x1 - x0) * (y1 - y0) / (width * height)
        if obj.type == pdfium.raw.FPDF_PAGEOBJ_IMAGE:
            if area >= .01:
                break
        else:
            body_paths += 1
            if body_paths >= 12 or (area > .015 and pdfium.raw.FPDFPath_CountSegments(obj) >= 80):
                break
    else:
        return False
    return not any(item.lyric_chords for item in layout_items(glyphs, 4))


def _overlaps(a: Glyph, b: Glyph) -> bool:
    return (min(a.x1, b.x1) > max(a.x0, b.x0) and min(a.y1, b.y1) > max(a.y0, b.y0))


def _windows_words(image: Path, page: int) -> list[Glyph]:
    command = [*_windows_command(), "-ImagePath", str(image)]
    result = subprocess.run(command, capture_output=True, timeout=60, creationflags=_quiet())
    if result.returncode:
        raise ChartToolError("Windows 文字识别未能读取谱面，请检查系统中文 OCR 语言包后重试。")
    chinese: list[Glyph] = []
    english_chords: list[Glyph] = []
    for word, x0, y0, x1, y1, english in json.loads(result.stdout.decode("utf-8-sig")):
        box = Glyph(word, x0, y0, x1, y1, page)
        if not english:
            chinese.append(box)
        elif valid_chord_symbol(normalize_chord_symbol(word)):
            english_chords.append(box)
    # The English recognizer recovers short chord names that Chinese OCR skips.
    # Never replace a lyric word just because a stroke looks like a Latin letter.
    return chinese + [box for box in english_chords if not any(_overlaps(box, word) for word in chinese)]


def parse_tesseract_tsv(payload: str, page: int) -> list[Glyph]:
    glyphs = []
    for line in payload.splitlines()[1:]:
        parts = line.split("\t")
        if len(parts) < 12 or parts[0] != "5":
            continue
        text = parts[11].strip()
        if not text:
            continue
        left, top, width, height = (float(parts[index]) for index in range(6, 10))
        if width > 0 and height > 0:
            glyphs.append(Glyph(text, left, top, left + width, top + height, page))
    return glyphs


def _ocr_image(image, number: int, directory: Path) -> list[Glyph]:
    path = directory / "page.png"
    image.save(path)
    windows_error = None
    if _windows_available():
        try:
            words = _windows_words(path, number)
            return recover_chord_glyphs(image, words, number)
        except (OSError, ValueError, subprocess.TimeoutExpired, ChartToolError) as exc:
            windows_error = exc
    binary = _tesseract()
    if not binary or "chi_sim" not in _languages(binary):
        if windows_error:
            raise ChartToolError("Windows OCR 读取失败，请检查中文 OCR 语言包后重试。") from windows_error
        raise ChartToolError("此 PDF 需要本地文字识别，缺少 Windows 中文 OCR 或 Tesseract 中文语言包 chi_sim。请安装后重启 BassTrace。")
    language = "chi_sim+eng" if "eng" in _languages(binary) else "chi_sim"
    try:
        result = subprocess.run([binary, str(path), "stdout", "-l", language, "--psm", "11", "tsv"],
                                capture_output=True, timeout=90, creationflags=_quiet())
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise ChartToolError("Tesseract 未能读取谱面，请检查语言包后重试。") from exc
    if result.returncode:
        raise ChartToolError("Tesseract 未能读取谱面，请检查语言包后重试。")
    return recover_chord_glyphs(image, parse_tesseract_tsv(result.stdout.decode("utf-8", "replace"), number), number)


def extract_glyphs(pdf: bytes) -> list[Glyph]:
    if not pdf.startswith(b"%PDF-"):
        raise ChartReadError("上传的文件不是有效的 PDF。")
    try:
        with _PDF_LOCK, pdfium.PdfDocument(pdf) as document, tempfile.TemporaryDirectory(prefix="basstrace-chart-") as directory:
            if len(document) > MAX_PAGES:
                raise ChartReadError(f"和弦谱页数过多，最多解析 {MAX_PAGES} 页。")
            glyphs = []
            for number in range(len(document)):
                with closing(document[number]) as page:
                    words = _text_boxes(page, number)
                    if _needs_ocr(page, words):
                        width, height = page.get_size()
                        if min(width, height) <= 0:
                            raise ChartReadError("和弦谱页面尺寸无效。")
                        scale = min(4.0, 3600 / max(width, height))
                        bitmap = page.render(scale=scale)
                        try:
                            with bitmap.to_pil() as image:
                                words = _ocr_image(image, number, Path(directory))
                        finally:
                            bitmap.close()
                    glyphs.extend(words)
                    if len(glyphs) > MAX_GLYPHS:
                        raise ChartReadError("和弦谱文字过多，请分段导入。")
            if not glyphs:
                raise ChartReadError("未提取到谱面文字，请检查 PDF 清晰度。")
            return glyphs
    except pdfium.PdfiumError as exc:
        raise ChartReadError("PDF 无法打开，请检查文件是否损坏或受密码保护。") from exc
