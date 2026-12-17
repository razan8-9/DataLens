#!/usr/bin/env python3
"""Render preview/app-preview.png and preview/app-preview.gif with PIL.

Reads preview/preview-data.json, which scripts/generate-preview.mjs
computes from the app's own modules and sample dataset — so the raster
preview shows the same real numbers as the SVG. The GIF progressively
reveals the monthly-revenue line, then the dashed forecast.

Usage:
    node scripts/generate-preview.mjs
    python3 scripts/render-preview-raster.py
Requires: Pillow (pip install Pillow). PNG/GIF are git-ignored;
preview/app-preview.svg is the committable preview.
"""

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
DATA = json.loads((ROOT / "preview" / "preview-data.json").read_text())

W, H = 1200, 675
BG = (241, 245, 249)
BLUE = (30, 64, 175)
ACCENT = (37, 99, 235)
ORANGE = (217, 119, 6)
TEXT = (15, 23, 42)
MUTED = (100, 116, 139)
GRID = (226, 232, 240)
WHITE = (255, 255, 255)

FONT_DIRS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
]
FONT_BOLD_DIRS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]


def font(size, bold=False):
    for path in FONT_BOLD_DIRS if bold else FONT_DIRS:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def money(n):
    return f"{n / 1e6:.2f}M" if n >= 1e6 else f"{round(n / 1000)}k"


def draw_frame(reveal=1.0):
    """reveal: 0..1 fraction of the monthly series drawn (for the GIF)."""
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)

    d.rectangle([0, 0, W, 104], fill=BLUE)
    d.text((70, 22), "DataLens — CSV explorer & insights", font=font(38, True), fill=WHITE)
    d.text(
        (70, 70),
        "App preview · rendered from the built-in sample dataset by the app's own modules",
        font=font(16),
        fill=(219, 234, 254),
    )

    kpis = [
        (f"{DATA['rows']} rows x {len(DATA['columns'])} cols", "sample dataset"),
        (money(DATA["totalRevenue"]), "total revenue"),
        (f"{DATA['anomalyCount']} outliers", f"in {DATA['anomalyRows']} rows (IQR)"),
        (f"R2 = {DATA['forecastR2']}", "linear trend fit"),
    ]
    for i, (big, small) in enumerate(kpis):
        x = 70 + i * 272
        d.rounded_rectangle([x, 128, x + 252, 202], radius=10, fill=WHITE, outline=GRID)
        d.text((x + 20, 140), big, font=font(21, True), fill=TEXT)
        d.text((x + 20, 174), small, font=font(14), fill=MUTED)

    # Monthly line + forecast
    d.text((70, 218), "Monthly revenue + 6-step linear forecast (dashed)",
           font=font(17, True), fill=TEXT)
    cx, cy, cw, ch = 70, 250, 660, 250
    series = [m["value"] for m in DATA["monthly"]]
    forecast = DATA["forecast"]
    all_y = series + forecast
    y_min, y_max = min(all_y) * 0.92, max(all_y) * 1.05
    total_points = len(series) + len(forecast)

    def x_at(i):
        return cx + (i / (total_points - 1)) * cw

    def y_at(v):
        return cy + ch - ((v - y_min) / (y_max - y_min)) * ch

    for t in (0, 0.25, 0.5, 0.75, 1):
        v = y_min + t * (y_max - y_min)
        y = y_at(v)
        d.line([cx, y, cx + cw, y], fill=GRID)
        label = money(v)
        d.text((cx - 10 - d.textlength(label, font=font(12)), y - 7),
               label, font=font(12), fill=MUTED)

    shown = max(2, round(len(series) * reveal))
    pts = [(x_at(i), y_at(series[i])) for i in range(shown)]
    d.line(pts, fill=ACCENT, width=3, joint="curve")
    for i in (0, 5, 11, 17):
        label = DATA["monthly"][i]["label"]
        d.text((x_at(i) - d.textlength(label, font=font(12)) / 2, cy + ch + 10),
               label, font=font(12), fill=MUTED)

    if reveal >= 1.0:
        fpts = [(x_at(len(series) - 1), y_at(series[-1]))] + [
            (x_at(len(series) + i), y_at(v)) for i, v in enumerate(forecast)
        ]
        for (x1, y1), (x2, y2) in zip(fpts, fpts[1:]):
            steps = 8
            for s in range(steps):
                if s % 2 == 0:
                    d.line(
                        [x1 + (x2 - x1) * s / steps, y1 + (y2 - y1) * s / steps,
                         x1 + (x2 - x1) * (s + 1) / steps,
                         y1 + (y2 - y1) * (s + 1) / steps],
                        fill=ORANGE, width=3,
                    )

    # Region bars
    d.text((830, 218), "Revenue by region", font=font(17, True), fill=TEXT)
    regions = DATA["byRegion"]
    max_region = max(r["value"] for r in regions)
    for i, r in enumerate(regions):
        y = 258 + i * 62
        bw = (r["value"] / max_region) * 180
        d.text((830, y + 4), r["label"], font=font(14), fill=(51, 65, 85))
        d.rounded_rectangle([916, y, 916 + bw, y + 26], radius=4, fill=ACCENT)
        d.text((922 + bw, y + 5), money(r["value"]), font=font(12), fill=MUTED)

    # Stats strip
    rs = DATA["revenueStats"]
    d.rounded_rectangle([70, 548, 1130, 640], radius=10, fill=WHITE, outline=GRID)
    d.text(
        (92, 564),
        f"revenue per row — mean {rs['mean']:,} · median {rs['median']:,} · "
        f"std {rs['std']:,} · min {rs['min']:,} · max {rs['max']:,} (planted outlier)",
        font=font(15), fill=(51, 65, 85),
    )
    d.text(
        (92, 596),
        "columns: " + "  ·  ".join(DATA["columns"])
        + f" · missing discount_pct: {DATA['discountMissing']}",
        font=font(12), fill=(51, 65, 85),
    )
    d.text(
        (70, 652),
        "Synthetic sample data generated in code. Forecast is a simple linear model — R2 shown, seasonality not modeled.",
        font=font(12), fill=MUTED,
    )
    return img


def main():
    preview = ROOT / "preview"
    draw_frame(1.0).save(preview / "app-preview.png")
    frames = [draw_frame(t / 11) for t in range(1, 12)]
    frames += [draw_frame(1.0)] * 6  # hold the finished frame
    frames[0].save(
        preview / "app-preview.gif",
        save_all=True,
        append_images=frames[1:],
        duration=140,
        loop=0,
    )
    print("wrote preview/app-preview.png and preview/app-preview.gif")


if __name__ == "__main__":
    main()
