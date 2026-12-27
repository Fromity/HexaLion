#!/usr/bin/env python3
"""Rasterize the HexaLion mark into Android mipmaps and web icons."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
WWW = ROOT / "app/src/main/assets/www"
RES = ROOT / "app/src/main/res"


def hex_points(cx, cy, r):
    import math
    pts = []
    for i in range(6):
        a = math.radians(-90 + i * 60)
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def draw_mark(size, rounded=True, pad_ratio=0.0):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = int(size * pad_ratio)
    box = [pad, pad, size - pad - 1, size - pad - 1]
    if rounded:
        radius = int(size * 0.23)
        d.rounded_rectangle(box, radius=radius, fill=(14, 16, 22, 255))
    cx = cy = size / 2
    outer = size * (0.40 if pad_ratio else 0.42)
    inner = outer * 0.78
    d.polygon(hex_points(cx, cy, outer), outline=(227, 154, 28, 255))
    # thicker hex ring
    for w in range(max(2, size // 42)):
        d.polygon(hex_points(cx, cy, outer - w), outline=(227, 154, 28, 255))
    d.polygon(hex_points(cx, cy, inner), fill=(196, 112, 18, 255))
    # face
    face_r = inner * 0.62
    d.ellipse([cx - face_r, cy - face_r * 0.85, cx + face_r, cy + face_r * 1.05], fill=(248, 231, 193, 255))
    # ears
    ear = face_r * 0.42
    d.polygon([(cx - face_r * 0.95, cy - face_r * 0.15), (cx - face_r * 1.25, cy - face_r * 0.85), (cx - face_r * 0.35, cy - face_r * 0.55)], fill=(138, 62, 10, 255))
    d.polygon([(cx + face_r * 0.95, cy - face_r * 0.15), (cx + face_r * 1.25, cy - face_r * 0.85), (cx + face_r * 0.35, cy - face_r * 0.55)], fill=(138, 62, 10, 255))
    eye_y = cy - face_r * 0.05
    eye_dx = face_r * 0.38
    er = max(2, int(size * 0.028))
    d.ellipse([cx - eye_dx - er, eye_y - er, cx - eye_dx + er, eye_y + er], fill=(26, 20, 12, 255))
    d.ellipse([cx + eye_dx - er, eye_y - er, cx + eye_dx + er, eye_y + er], fill=(26, 20, 12, 255))
    # nose
    nw, nh = face_r * 0.22, face_r * 0.16
    ny = cy + face_r * 0.28
    d.ellipse([cx - nw, ny - nh, cx + nw, ny + nh], fill=(197, 106, 18, 255))
    return img


def save(img, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG")
    print("wrote", path, img.size)


def main():
    save(draw_mark(192), WWW / "icon-192.png")
    save(draw_mark(512), WWW / "icon-512.png")
    preview = ROOT / "docs"
    preview.mkdir(exist_ok=True)
    save(draw_mark(512), preview / "logo-preview.png")

    densities = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }
    fg_densities = {
        "mipmap-mdpi": 108,
        "mipmap-hdpi": 162,
        "mipmap-xhdpi": 216,
        "mipmap-xxhdpi": 324,
        "mipmap-xxxhdpi": 432,
    }
    for folder, size in densities.items():
        icon = draw_mark(size)
        save(icon, RES / folder / "ic_launcher.png")
        save(icon, RES / folder / "ic_launcher_round.png")
    for folder, size in fg_densities.items():
        # adaptive foreground: transparent canvas, mark inset in safe zone
        fg = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        mark = draw_mark(int(size * 0.72), rounded=False)
        off = (size - mark.size[0]) // 2
        fg.paste(mark, (off, off), mark)
        save(fg, RES / folder / "ic_launcher_foreground.png")


if __name__ == "__main__":
    main()
