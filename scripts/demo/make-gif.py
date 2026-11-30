"""Turns the frames saved by record.spec.js (build/demo/) into docs/demo.gif.

Frames are sampled at a fixed rate, identical neighbours are merged into one longer frame, and
the result is checked to stay under the length limit. Needs Python 3 with Pillow.

    python3 scripts/demo/make-gif.py [--fps 10] [--width 1280] [--max-seconds 45]
"""

import argparse
import json
import sys
from pathlib import Path

from PIL import Image, ImageChops

SRC = Path("build/demo")
OUT = Path("docs/demo.gif")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--fps", type=float, default=10)
    ap.add_argument("--width", type=int, default=1280)
    ap.add_argument("--max-seconds", type=float, default=45)
    args = ap.parse_args()

    meta = json.loads((SRC / "frames.json").read_text())
    frames, end = meta["frames"], meta["end"]
    start = frames[0]["t"]
    length = end - start
    if length >= args.max_seconds:
        sys.exit(f"The recording is {length:.1f} s; it must be shorter than {args.max_seconds:g} s.")

    # Which saved frame is on screen at each tick.
    step = 1 / args.fps
    shown, i, t = [], 0, start
    while t < end:
        while i + 1 < len(frames) and frames[i + 1]["t"] <= t:
            i += 1
        shown.append(i)
        t += step

    images, durations, last = [], [], None
    for idx in shown:
        if idx == last:
            durations[-1] += step
            continue
        img = Image.open(SRC / "frames" / frames[idx]["file"]).convert("RGB")
        if img.width != args.width:
            img = img.resize((args.width, round(img.height * args.width / img.width)), Image.LANCZOS)
        if images and not ImageChops.difference(img, images[-1]).getbbox():
            durations[-1] += step  # a repaint that changed nothing
        else:
            images.append(img)
            durations.append(step)
        last = idx

    # One palette for the whole clip, taken from a strip of sampled frames: static areas then encode
    # identically from frame to frame, so each frame only stores what changed.
    samples = images[:: max(1, len(images) // 24)]
    strip = Image.new("RGB", (images[0].width, images[0].height * len(samples)))
    for k, im in enumerate(samples):
        strip.paste(im, (0, k * im.height))
    palette = strip.quantize(colors=255, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    paletted = [im.quantize(palette=palette, dither=Image.Dither.NONE) for im in images]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    paletted[0].save(
        OUT,
        save_all=True,
        append_images=paletted[1:],
        duration=[round(d * 1000) for d in durations],
        loop=0,
        optimize=True,
        disposal=1,
    )
    size = OUT.stat().st_size / 1e6
    print(f"Wrote {OUT}: {len(images)} frames, {sum(durations):.1f} s, {size:.1f} MB")


if __name__ == "__main__":
    main()
