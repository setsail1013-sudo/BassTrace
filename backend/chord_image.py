"""Recover short chord labels skipped by OCR using other printed instances on that page."""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from statistics import median

import numpy as np
from PIL import Image
from scipy import ndimage

from .chord_chart import Glyph
from .models import normalize_chord_symbol, valid_chord_symbol


@dataclass
class _Shape:
    box: tuple[int, int, int, int]
    ink: np.ndarray

    @property
    def width(self):
        return self.box[2] - self.box[0]

    @property
    def height(self):
        return self.box[3] - self.box[1]


def _shapes(mask: np.ndarray, height: float) -> list[_Shape]:
    # Join the small gap inside Bm, F#m7, etc. Crop back to the actual ink.
    dilation = max(3, round(height * .29) | 1)
    labels, _ = ndimage.label(ndimage.maximum_filter1d(mask, size=dilation, axis=1))
    shapes = []
    for region in ndimage.find_objects(labels):
        if region is None:
            continue
        ys, xs = region
        h, w = ys.stop - ys.start, xs.stop - xs.start
        if not (.45 * height <= h <= 1.9 * height and w <= 12 * height):
            continue
        local = mask[region]
        rows, cols = np.nonzero(local)
        if len(rows) < 5:
            continue
        left, right = int(cols.min()), int(cols.max()) + 1
        top, bottom = int(rows.min()), int(rows.max()) + 1
        pixels = Image.fromarray(local[top:bottom, left:right].astype('uint8') * 255)
        ink = np.asarray(pixels.resize((24, 28), Image.Resampling.BOX), dtype=np.float32) / 255
        shapes.append(_Shape((xs.start + left, ys.start + top, xs.start + right, ys.start + bottom), ink))
    return shapes


def _overlap(a, b):
    width = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    height = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return width * height


def _similarity(a: _Shape, b: _Shape) -> float:
    return 1 - float(np.abs(a.ink - b.ink).sum() / max(1., (a.ink + b.ink).sum()))


def recover_chord_glyphs(image: Image.Image, glyphs: list[Glyph], page: int) -> list[Glyph]:
    """Transfer a label only between matching printed shapes; preserve the new instance's position."""
    page_words = [g for g in glyphs if g.page == page and g.x1 > g.x0 and g.y1 > g.y0]
    recognised = [(g, normalize_chord_symbol(g.text)) for g in page_words]
    seeds = [(g, name) for g, name in recognised if valid_chord_symbol(name)]
    if len(seeds) < 2:
        return glyphs
    height = median(g.y1 - g.y0 for g, _ in seeds)
    scale = min(1., 25 / height, 3200 / max(image.size))
    grayscale = image.convert("L").resize(
        (max(1, round(image.width * scale)), max(1, round(image.height * scale))), Image.Resampling.LANCZOS)
    shapes = _shapes(np.asarray(grayscale) < 155, height * scale)
    if not shapes:
        return glyphs

    examples: dict[str, list[_Shape]] = defaultdict(list)
    occupied = set()
    band = max(1, round(height * scale))
    by_band = defaultdict(list)
    for i, shape in enumerate(shapes):
        by_band[shape.box[1] // band].append((i, shape))
    for glyph, name in seeds:
        box = tuple(v * scale for v in (glyph.x0, glyph.y0, glyph.x1, glyph.y1))
        area = (box[2] - box[0]) * (box[3] - box[1])
        row = int(box[1] // band)
        nearby = (entry for key in range(row - 1, row + 2) for entry in by_band.get(key, ()))
        for i, shape in nearby:
            intersection = _overlap(shape.box, box)
            if intersection < .71 * area or intersection < .83 * shape.width * shape.height:
                continue
            # Identical exemplars add no information, even on very long charts.
            templates = examples[name]
            if len(templates) < 48 and not any(
                t.width == shape.width and t.height == shape.height and _similarity(t, shape) > .98 for t in templates
            ):
                templates.append(shape)
            occupied.add(i)
            break
    if not examples:
        return glyphs

    recovered = []
    replaced = set()
    for i, shape in enumerate(shapes):
        if i in occupied:
            continue
        matches = []
        for name, templates in examples.items():
            best = 0.
            for template in templates:
                if (abs(template.width - shape.width) > max(2, .09 * template.width)
                        or abs(template.height - shape.height) > max(2, .09 * template.height)):
                    continue
                best = max(best, _similarity(shape, template))
            if best >= .855:
                matches.append((best, name))
        matches.sort(reverse=True)
        if not matches or matches[0][0] < .89 or (len(matches) > 1 and matches[0][0] - matches[1][0] < .035):
            continue
        box = tuple(n / scale for n in shape.box)
        overlaps = [(g, _overlap(box, (g.x0, g.y0, g.x1, g.y1))) for g in page_words
                    if g.y0 < box[3] and g.y1 > box[1] and g.x0 < box[2] and g.x1 > box[0]]
        # Avoid stealing a letter from inside a longer word already read by OCR.
        if any(area > .25 * (box[2] - box[0]) * (box[3] - box[1]) and
               area < .65 * (g.x1 - g.x0) * (g.y1 - g.y0) for g, area in overlaps):
            continue
        replaced.update(id(g) for g, area in overlaps if area >= .65 * (g.x1 - g.x0) * (g.y1 - g.y0))
        recovered.append(Glyph(matches[0][1], *box, page))
    return [g for g in glyphs if id(g) not in replaced] + recovered
