#!/usr/bin/env python3
"""Render ayah text to transparent PNGs with real Arabic shaping (Pillow + Raqm/HarfBuzz).

Two modes:
  textimg.py --text "..." --out a.png [options]
  textimg.py --spec job.json      # {"canvas":[1920,1080],"cy":0.72,"font":"...","stroke":4,
                                  #  "items":[{"text":"...","out":"a.png"}, ...]}

Each PNG is a full 1920x1080 transparent canvas with the text block centred
horizontally and its middle at --cy of the height, so ffmpeg overlays it at 0:0.
The font size is picked automatically: the largest size at which the ayah fits in
two lines inside the safe width. Everything scales with the canvas height, so a
1280x720 frame gets the same proportion of text as a 1920x1080 frame.
"""
import argparse
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

# Font ladder at 1080p; scaled by canvas_height/1080 for other frame sizes.
SIZES_1080 = [76, 72, 68, 64, 60, 56, 52, 48, 44]
# Safe width as a fraction of the canvas width: leaves a margin on both sides so
# no line ever touches the frame edge.
MAX_W_FRAC = 0.78
MAX_LINES = 2


def sizes_for(h):
    k = h / 1080.0
    return [max(24, int(round(x * k))) for x in SIZES_1080]


def measure(draw, text, font, stroke):
    box = draw.textbbox((0, 0), text, font=font, direction="rtl", language="ar",
                        anchor="la", stroke_width=stroke)
    return box[2] - box[0], box[3] - box[1]


def wrap(draw, text, font, stroke, max_w):
    words = text.split()
    lines, cur = [], []
    for w in words:
        trial = " ".join(cur + [w])
        wpx, _ = measure(draw, trial, font, stroke)
        if cur and wpx > max_w:
            lines.append(" ".join(cur))
            cur = [w]
        else:
            cur.append(w)
    if cur:
        lines.append(" ".join(cur))
    return lines


def fit(draw, text, font_path, stroke, max_w, sizes, max_lines=MAX_LINES):
    for size in sizes:
        font = ImageFont.truetype(font_path, size, layout_engine=ImageFont.Layout.RAQM)
        lines = wrap(draw, text, font, stroke, max_w)
        widest = max(measure(draw, ln, font, stroke)[0] for ln in lines)
        if len(lines) <= max_lines and widest <= max_w:
            return font, size, lines
    font = ImageFont.truetype(font_path, sizes[-1], layout_engine=ImageFont.Layout.RAQM)
    return font, sizes[-1], wrap(draw, text, font, stroke, max_w)


def render_one(text, out, font_path, canvas, cy, stroke, fill, stroke_col, max_lines=MAX_LINES, bottom=None):
    cw, ch = canvas
    img = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    text = " ".join(str(text).split())
    if not text:
        img.save(out)
        return 0, 0
    font, size, lines = fit(d, text, font_path, stroke, int(cw * MAX_W_FRAC), sizes_for(ch), max_lines)
    line_h = int(size * 1.45)
    if bottom is not None:
        top = ch - bottom - line_h * len(lines)      # anchor the block above the watermark
    else:
        top = ch * cy - (line_h * len(lines)) / 2.0
    for i, ln in enumerate(lines):
        y = top + i * line_h + line_h / 2.0
        d.text((cw / 2.0, y), ln, font=font, fill=fill, anchor="mm",
               direction="rtl", language="ar",
               stroke_width=stroke, stroke_fill=stroke_col)
    img.save(out)
    return size, len(lines)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--spec")
    p.add_argument("--text")
    p.add_argument("--out")
    p.add_argument("--font", default=os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                                  "..", "assets", "fonts", "NotoNaskhArabic-Bold.ttf"))
    p.add_argument("--stroke", type=int, default=4)
    p.add_argument("--fill", default="000000")
    p.add_argument("--stroke-col", default="ffffff")
    p.add_argument("--canvas", default="1920x1080")
    p.add_argument("--cy", type=float, default=0.72)
    a = p.parse_args()

    if a.spec:
        spec = json.load(open(a.spec, encoding="utf-8"))
        canvas = tuple(spec.get("canvas", [1920, 1080]))
        font = spec.get("font", a.font)
        stroke = spec.get("stroke", a.stroke)
        fill = "#" + spec.get("fill", a.fill)
        scol = "#" + spec.get("stroke_col", a.stroke_col)
        cy = spec.get("cy", a.cy)
        bottom = spec.get("bottom")
        n = 0
        for item in spec.get("items", []):
            render_one(item["text"], item["out"], font, canvas, cy, stroke, fill, scol, MAX_LINES, bottom)
            n += 1
        print("rendered %d" % n)
        return 0

    if not a.text or not a.out:
        print("need --text and --out, or --spec", file=sys.stderr)
        return 2
    cw, ch = (int(x) for x in a.canvas.lower().split("x"))
    size, nl = render_one(a.text, a.out, a.font, (cw, ch), a.cy, a.stroke,
                          "#" + a.fill, "#" + a.stroke_col)
    print("%s size=%d lines=%d" % (a.out, size, nl))
    return 0


if __name__ == "__main__":
    sys.exit(main())
