#!/usr/bin/env python3
"""Export a collector's wall photo for /residence, with every trace of
where it was taken removed.

    python3 scripts/export-residence-photo.py <photo> images/residence/<id>.jpg

Phone photos carry EXIF: GPS coordinates to a few metres, the phone model,
the time it was taken. A wall photo published with its EXIF intact would
put a collector's home on a map, so this writes a fresh JPEG from the
pixels alone (orientation applied first, then every metadata block
dropped) and reopens the result to prove it carries none.
scripts/check-site.mjs checks the same thing on every commit.

1600px on the long edge, JPEG quality 78, progressive, sRGB. Prints
"<width> <height> <bytes>" on success for scripts/residence.mjs.
HEIC from an iPhone: export it as JPEG first (Photos → Export, or
"Most Compatible" in Settings → Camera → Formats).
"""
import sys
from pathlib import Path

from PIL import Image, ImageOps

LONG_EDGE = 1600
QUALITY = 78


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    source, destination = Path(sys.argv[1]), Path(sys.argv[2])
    if source.suffix.lower() in ('.heic', '.heif'):
        raise SystemExit('HEIC is not supported: export the photo as JPEG first')
    with Image.open(source) as im:
        im = ImageOps.exif_transpose(im)  # bake in the rotation before EXIF goes
        im = im.convert('RGB')
        w, h = im.size
        scale = LONG_EDGE / max(w, h)
        size = (round(w * scale), round(h * scale)) if scale < 1 else (w, h)
        im = im.resize(size, Image.LANCZOS)
        # A new image from raw pixels carries no info dict at all: no EXIF,
        # XMP, ICC, comments or thumbnails can ride along.
        clean = Image.frombytes('RGB', im.size, im.tobytes())
        destination.parent.mkdir(parents=True, exist_ok=True)
        clean.save(destination, 'JPEG', quality=QUALITY, optimize=True, progressive=True)
    with Image.open(destination) as out:
        leaked = [k for k in ('exif', 'xmp', 'XML:com.adobe.xmp', 'comment', 'icc_profile') if out.info.get(k)]
        if leaked or len(out.getexif()):
            destination.unlink()
            raise SystemExit(f'metadata survived the export ({", ".join(leaked) or "exif"}); nothing written')
    print(size[0], size[1], destination.stat().st_size)


if __name__ == '__main__':
    main()
