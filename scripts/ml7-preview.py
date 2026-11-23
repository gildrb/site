# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==11.3.0", "numpy"]
# ///
"""Builds the homepage preview of mL7: its mark optically centred in the 16:10 frame.

    uv run scripts/ml7-preview.py

public/images/optimized/gil-rodrigues-ml7-preview-<width>.webp, from the page's picture
(`ml7-logo-system`). The frame crops every picture from its top (`preview.ts`), which leaves this
mark low and right of centre: its brush trails up and out of the letters. The optical centre is
taken halfway between the ink's bounding box and its centre of mass, so neither the long, light
brush nor the heavy letters alone decide it; the white ground is carried on to the frame's edges.
"""

from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
IMAGES = ROOT / "public/images/optimized"
SOURCE = IMAGES / "gil-rodrigues-ml7-logo-system-1600.webp"
OUT = "gil-rodrigues-ml7-preview-{width}.webp"
WIDTHS = [480, 720, 960, 1280, 1600]
SIZE = (1600, 1000)
# Channel sums under this much below white count as ground (anti-aliasing and compression).
GROUND = 30


def optical_centre(image: Image.Image) -> tuple[float, float]:
    pixels = np.asarray(image.convert("RGB")).astype(float)
    ink = 255 * 3 - pixels.sum(axis=2)
    ink[ink < GROUND] = 0
    rows, columns = np.nonzero(ink)
    box = ((columns.min() + columns.max()) / 2, (rows.min() + rows.max()) / 2)
    mass = (
        (ink.sum(axis=0) * np.arange(ink.shape[1])).sum() / ink.sum(),
        (ink.sum(axis=1) * np.arange(ink.shape[0])).sum() / ink.sum(),
    )
    return ((box[0] + mass[0]) / 2, (box[1] + mass[1]) / 2)


def main() -> None:
    source = Image.open(SOURCE).convert("RGB")
    x, y = optical_centre(source)
    frame = Image.new("RGB", SIZE, "white")
    frame.paste(source, (round(SIZE[0] / 2 - x), round(SIZE[1] / 2 - y)))
    for width in WIDTHS:
        sized = frame.resize((width, round(width * SIZE[1] / SIZE[0])), Image.Resampling.LANCZOS)
        sized.save(IMAGES / OUT.format(width=width), "WEBP", quality=88, method=6)
    print(f"optical centre ({x:.0f}, {y:.0f}) of {source.size}")


if __name__ == "__main__":
    main()
