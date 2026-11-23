# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==11.3.0"]
# ///
"""Builds the homepage previews of Eukhe and Elpis from the animations in their READMEs.

    uv run scripts/readme-previews.py

Each preview is a recording, as the Work rows' are: public/videos/gil-rodrigues-<id>.mp4 and its
poster, public/images/optimized/gil-rodrigues-<id>-<width>.webp. Both are cut to 16:10, the frame
the homepage previews in (`preview-frame.ts`). Eukhe's six animations play whole, one after
another, in the README's order; each opens and closes on its empty chart, so they join without a
cut. Elpis keeps the top of its phone terminal, as the frame keeps every screenshot's top.
"""

import struct
import subprocess
import urllib.request
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
VIDEOS = ROOT / "public/videos"
IMAGES = ROOT / "public/images/optimized"
FPS = 30
RATIO = 16 / 10
POSTER_WIDTHS = [480, 720, 960]


@dataclass(frozen=True)
class Preview:
    id: str
    # The animations, played whole, one after another.
    sources: list[str]
    # The output's width; its height follows from the ratio.
    width: int
    # Which animation and which share of it the poster shows.
    poster: tuple[int, float]


EUKHE = "https://raw.githubusercontent.com/gildrb/eukhe/HEAD/media/{}.webp"

PREVIEWS = [
    Preview(
        id="eukhe-checks",
        sources=[
            EUKHE.format(name)
            for name in ["sort-1", "sort-2", "sort-3", "sort-limit", "sort-crash", "sort-split"]
        ],
        width=960,
        poster=(1, 0.5),
    ),
    Preview(
        id="elpis-demo",
        sources=["https://raw.githubusercontent.com/gildrb/elpis/HEAD/.github/demo.webp"],
        width=480,
        poster=(0, 0.6),
    ),
]


def durations(data: bytes) -> list[int]:
    """Each frame's duration in milliseconds, from the animation's ANMF chunks."""
    found: list[int] = []
    at = 12
    while at + 8 <= len(data):
        size = struct.unpack("<I", data[at + 4 : at + 8])[0]
        if data[at : at + 4] == b"ANMF":
            found.append(int.from_bytes(data[at + 20 : at + 23], "little"))
        at += 8 + size + (size & 1)
    return found


def crop(frame: Image.Image) -> Image.Image:
    """The frame's centred 16:10 when wider, its top 16:10 when taller."""
    width, height = frame.size
    if width / height > RATIO:
        cut = round(height * RATIO)
        left = (width - cut) // 2
        return frame.crop((left, 0, left + cut, height))
    return frame.crop((0, 0, width, round(width / RATIO)))


def download(url: str) -> bytes:
    with urllib.request.urlopen(url) as response:
        return response.read()


def frames(url: str, width: int) -> list[Image.Image]:
    """The animation at a steady rate, cut to 16:10 and sized to `width`; repeats share one
    image, so a clip holds only its own frames."""
    data = download(url)
    times = durations(data)
    image = Image.open(BytesIO(data))
    if len(times) != image.n_frames:
        raise RuntimeError(f"{url}: {len(times)} durations for {image.n_frames} frames.")
    size = (width, round(width / RATIO))
    out: list[Image.Image] = []
    elapsed = 0
    for index, duration in enumerate(times):
        elapsed += duration
        image.seek(index)
        frame = crop(image.convert("RGB")).resize(size, Image.Resampling.LANCZOS)
        out.extend([frame] * (round(elapsed * FPS / 1000) - len(out)))
    return out


def build(preview: Preview) -> None:
    """Writes the animations in order into one recording, holding one at a time."""
    width, height = preview.width, round(preview.width / RATIO)
    out = VIDEOS / f"gil-rodrigues-{preview.id}.mp4"
    command = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{width}x{height}", "-r", str(FPS), "-i", "-",
        "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-crf", "26",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", str(out),
    ]
    which, share = preview.poster
    still: Image.Image | None = None
    count = 0
    with subprocess.Popen(command, stdin=subprocess.PIPE) as ffmpeg:
        if ffmpeg.stdin is None:
            raise RuntimeError("ffmpeg has no input pipe.")
        for index, url in enumerate(preview.sources):
            clip = frames(url, width)
            if index == which:
                still = clip[int(len(clip) * share)]
            for frame in clip:
                ffmpeg.stdin.write(frame.tobytes())
            count += len(clip)
        ffmpeg.stdin.close()
    if ffmpeg.returncode != 0:
        raise RuntimeError(f"ffmpeg failed with {ffmpeg.returncode}.")
    if still is None:
        raise RuntimeError(f"{preview.id}: no frame for the poster.")
    for poster_width in POSTER_WIDTHS:
        if poster_width > preview.width:
            continue
        sized = still.resize((poster_width, round(poster_width / RATIO)), Image.Resampling.LANCZOS)
        sized.save(IMAGES / f"gil-rodrigues-{preview.id}-{poster_width}.webp", "WEBP", quality=82, method=6)
    print(f"{preview.id}: {len(preview.sources)} animation(s), {count / FPS:.1f} s")


def main() -> None:
    for preview in PREVIEWS:
        build(preview)


if __name__ == "__main__":
    main()
