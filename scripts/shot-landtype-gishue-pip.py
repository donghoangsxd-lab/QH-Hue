#!/usr/bin/env python3
"""Chụp 3 mẫu lô spatial-pip trên nền vệ tinh ESRI (crop). Không gọi gisHue."""
from __future__ import annotations

import json
import math
import urllib.request
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    import subprocess
    import sys

    subprocess.check_call([sys.executable, "-m", "pip", "install", "--user", "Pillow"])
    from PIL import Image, ImageDraw, ImageFont

OUT = Path("docs/screenshots/landtype-gishue-pip")
FILL = Path("public/data/landtype-gishue-fill.json")
TILE = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
Z = 18
SIZE = 640  # output px
PAD_M = 80


def lonlat_to_pixel(lon, lat, z):
    n = 2.0**z
    x = (lon + 180.0) / 360.0 * n
    lat_r = math.radians(lat)
    y = (1.0 - math.log(math.tan(lat_r) + 1.0 / math.cos(lat_r)) / math.pi) / 2.0 * n
    return x, y


def fetch_tile(z, x, y):
    url = TILE.format(z=z, x=int(x), y=int(y))
    req = urllib.request.Request(url, headers={"User-Agent": "QH-Hue-pip-shot/1.0"})
    with urllib.request.urlopen(req, timeout=30) as res:
        from io import BytesIO

        return Image.open(BytesIO(res.read())).convert("RGB")


def mosaic(lon, lat, z=Z, out_size=SIZE, pad_m=PAD_M):
    # meters per pixel approx at lat
    mpp = 156543.03392 * math.cos(math.radians(lat)) / (2**z)
    half_m = pad_m + 40
    half_px = half_m / mpp
    cx, cy = lonlat_to_pixel(lon, lat, z)
    # world pixel bbox
    left = cx * 256 - half_px
    top = cy * 256 - half_px
    right = cx * 256 + half_px
    bottom = cy * 256 + half_px
    tx0, ty0 = int(math.floor(left / 256)), int(math.floor(top / 256))
    tx1, ty1 = int(math.floor(right / 256)), int(math.floor(bottom / 256))
    w = (tx1 - tx0 + 1) * 256
    h = (ty1 - ty0 + 1) * 256
    canvas = Image.new("RGB", (w, h))
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            try:
                tile = fetch_tile(z, tx, ty)
            except Exception:
                tile = Image.new("RGB", (256, 256), (40, 40, 40))
            canvas.paste(tile, ((tx - tx0) * 256, (ty - ty0) * 256))
    # crop to center out_size
    ox = int(cx * 256 - left) - tx0 * 256
    oy = int(cy * 256 - top) - ty0 * 256
    # ox/oy relative to canvas: pixel of center in mosaic
    cx_m = (cx * 256) - tx0 * 256
    cy_m = (cy * 256) - ty0 * 256
    box = (
        int(cx_m - out_size / 2),
        int(cy_m - out_size / 2),
        int(cx_m + out_size / 2),
        int(cy_m + out_size / 2),
    )
    # pad if needed
    pad = Image.new("RGB", (out_size + 8, out_size + 8), (20, 20, 20))
    region = canvas.crop(
        (
            max(0, box[0]),
            max(0, box[1]),
            min(canvas.width, box[2]),
            min(canvas.height, box[3]),
        )
    )
    img = Image.new("RGB", (out_size, out_size), (30, 30, 30))
    img.paste(region, (max(0, -box[0]), max(0, -box[1])))
    return img, mpp


def main():
    doc = json.loads(FILL.read_text(encoding="utf-8"))
    samples = []
    seen_xy = set()
    for slug, sch in doc.get("schemes", {}).items():
        for lot in sch.get("lots") or []:
            xy = lot.get("xy") or {}
            lon, lat = xy.get("lon"), xy.get("lat")
            if lon is None or lat is None:
                continue
            key = (round(lon, 5), round(lat, 5))
            if key in seen_xy:
                continue
            seen_xy.add(key)
            samples.append({"slug": slug, "mapid": sch.get("mapid"), **lot})
            if len(samples) >= 3:
                break
        if len(samples) >= 3:
            break

    OUT.mkdir(parents=True, exist_ok=True)
    report = []
    for i, s in enumerate(samples, 1):
        lon, lat = s["xy"]["lon"], s["xy"]["lat"]
        img, mpp = mosaic(lon, lat)
        draw = ImageDraw.Draw(img)
        # marker cross + circle at center
        c = img.width // 2
        r = max(12, int(18))
        draw.ellipse((c - r, c - r, c + r, c + r), outline=(255, 64, 64), width=3)
        draw.line((c - r - 8, c, c + r + 8, c), fill=(255, 220, 0), width=2)
        draw.line((c, c - r - 8, c, c + r + 8), fill=(255, 220, 0), width=2)
        label = f"{s['loai']} | {s.get('areaM2')} m2 | pip"
        draw.rectangle((8, 8, 8 + 8 * len(label) + 12, 36), fill=(0, 0, 0, 180))
        draw.text((14, 14), label, fill=(255, 255, 255))
        full = OUT / f"pip-sample-{i}-full.png"
        crop = OUT / f"pip-sample-{i}-crop.png"
        img.save(full)
        # tighter crop
        side = 320
        box = (c - side // 2, c - side // 2, c + side // 2, c + side // 2)
        img.crop(box).save(crop)
        report.append(
            {
                "i": i,
                "slug": s["slug"],
                "mapid": s["mapid"],
                "loai": s["loai"],
                "areaM2": s.get("areaM2"),
                "lon": lon,
                "lat": lat,
                "full": str(full).replace("\\", "/"),
                "crop": str(crop).replace("\\", "/"),
            }
        )
        print("wrote", full, crop)
    (OUT / "shot-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
