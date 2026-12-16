#!/usr/bin/env python3
"""Export a print's 1200x630 link-preview card from its web JPEG.

    python3 scripts/export-share-card.py images/prints/web/<slug>.jpg images/prints/share/<slug>.jpg \\
        --plate "No. 26" --title "Sisterhood" --edition "Edition of 15"

The card is what WhatsApp, Facebook and X show when someone shares
prints/<slug>/ (scripts/build-share-pages.mjs runs this; don't call it by
hand unless you are testing). Layout, house style: white field, the whole
work on the left with a hairline edge (never cropped), plate number,
title and edition on the right in Courier, the brand and URL at the foot.
Monochrome, no shadows.

Courier New where installed (macOS), else Liberation Mono, which has the
same metrics. Prints "<width> <height> <bytes>" on success.
"""
import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
PAD = 60                    # outer margin
GAP = 64                    # between the work and the text column
MAX_ART_W = 600             # landscape works stop here, leaving the text room
TEXT_MIN_W = 380
BLACK, MUTED, HAIR = (0, 0, 0), (111, 111, 111), (220, 220, 220)
QUALITY = 84

FONT_DIRS = [
    '/System/Library/Fonts/Supplemental', '/Library/Fonts',
    '/usr/share/fonts/truetype/msttcorefonts', '/usr/share/fonts/truetype/liberation',
    '/usr/share/fonts/truetype/liberation2',
]
FONT_FILES = {
    'regular': ['Courier New.ttf', 'cour.ttf', 'LiberationMono-Regular.ttf'],
    'italic': ['Courier New Italic.ttf', 'couri.ttf', 'LiberationMono-Italic.ttf'],
}


def font(kind, size):
    for d in FONT_DIRS:
        for name in FONT_FILES[kind]:
            p = Path(d) / name
            if p.exists():
                return ImageFont.truetype(str(p), size)
    raise SystemExit('no Courier New or Liberation Mono font found')


def tracked_width(text, f, tracking):
    if not text:
        return 0
    return sum(f.getlength(c) for c in text) + tracking * (len(text) - 1)


def draw_tracked(d, xy, text, f, fill, tracking):
    x, y = xy
    for c in text:
        d.text((x, y), c, font=f, fill=fill)
        x += f.getlength(c) + tracking


def wrap(text, f, tracking, width):
    lines, line = [], ''
    for word in text.split():
        cand = f'{line} {word}'.strip()
        if line and tracked_width(cand, f, tracking) > width:
            lines.append(line)
            line = word
        else:
            line = cand
    if line:
        lines.append(line)
    return lines


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('--plate', default='')
    ap.add_argument('--title', required=True)
    ap.add_argument('--edition', default='')
    a = ap.parse_args()

    card = Image.new('RGB', (W, H), (255, 255, 255))
    d = ImageDraw.Draw(card)

    # The work, whole, as tall as the card allows
    with Image.open(a.src) as art:
        art = art.convert('RGB')
        box_h = H - 2 * PAD
        max_w = min(MAX_ART_W, W - 2 * PAD - GAP - TEXT_MIN_W)
        scale = min(box_h / art.height, max_w / art.width)
        aw, ah = round(art.width * scale), round(art.height * scale)
        art = art.resize((aw, ah), Image.LANCZOS)
    ax, ay = PAD, (H - ah) // 2
    card.paste(art, (ax, ay))
    d.rectangle([ax - 1, ay - 1, ax + aw, ay + ah], outline=HAIR, width=1)

    # Text column
    tx = ax + aw + GAP
    tw = W - PAD - tx
    small, title_f = font('regular', 17), None
    for size in (40, 36, 32, 28, 25):
        title_f = font('regular', size)
        lines = wrap(a.title.upper(), title_f, size * 0.16, tw)
        if len(lines) <= 3 and all(tracked_width(l, title_f, size * 0.16) <= tw for l in lines):
            break
    size = title_f.size
    t_track, lead = size * 0.16, round(size * 1.45)

    y = ay + 4                  # text column spans the work's own height
    if a.plate:
        draw_tracked(d, (tx, y), a.plate.upper(), small, MUTED, 17 * 0.3)
        y += 56
    for l in lines:
        draw_tracked(d, (tx, y), l, title_f, BLACK, t_track)
        y += lead
    if a.edition:
        y += 14
        draw_tracked(d, (tx, y), a.edition, font('regular', 20), MUTED, 20 * 0.05)

    # Foot: brand over a hairline, URL beside it
    brand, url, ft = 'FOLA ADELEKE®', 'FOLAADELEKE.COM', 17 * 0.2
    side_by_side = tracked_width(brand, small, ft) + 32 + tracked_width(url, small, ft) <= tw
    fy = ay + ah - (18 if side_by_side else 48)
    d.line([tx, fy - 22, W - PAD, fy - 22], fill=BLACK, width=1)
    draw_tracked(d, (tx, fy), brand, small, BLACK, ft)
    if side_by_side:
        draw_tracked(d, (W - PAD - tracked_width(url, small, ft), fy), url, small, MUTED, ft)
    else:
        draw_tracked(d, (tx, fy + 30), url, small, MUTED, ft)

    dst = Path(a.dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    card.save(dst, 'JPEG', quality=QUALITY, optimize=True, progressive=True)
    print(W, H, dst.stat().st_size)


if __name__ == '__main__':
    main()
