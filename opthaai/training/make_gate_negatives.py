"""Synthetic hard negatives for the image-type gate (class "other").

Blank, gradient, noise, document-like and shape images, passed through the
exact gate preprocessing, so that empty or meaningless uploads are not
mistaken for a fundus photo or an OCT scan.

Usage: python make_gate_negatives.py CANON_DIR [n]

By Dr. Saad Islam
"""
from __future__ import annotations

import os
import sys

import numpy as np
import pandas as pd
from PIL import Image, ImageDraw

import preprocess as P


def synth(rng: np.random.Generator, k: int) -> Image.Image:
    w, h = int(rng.integers(200, 1200)), int(rng.integers(200, 1200))
    kind = k % 7
    if kind == 0:  # solid colour (including black and white)
        c = tuple(int(v) for v in (rng.integers(0, 256, 3) if rng.random() < 0.6 else [rng.choice([0, 255])] * 3))
        return Image.new("RGB", (w, h), c)
    if kind == 1:  # linear gradient
        a, b = rng.integers(0, 256, 3), rng.integers(0, 256, 3)
        t = np.linspace(0, 1, w)[None, :, None] if rng.random() < 0.5 else np.linspace(0, 1, h)[:, None, None]
        arr = a * (1 - t) + b * t
        return Image.fromarray(np.broadcast_to(arr, (h, w, 3)).astype(np.uint8))
    if kind == 2:  # noise
        arr = rng.normal(rng.uniform(30, 220), rng.uniform(5, 80), (h, w, 1 if rng.random() < 0.5 else 3))
        arr = np.clip(arr, 0, 255).astype(np.uint8)
        return Image.fromarray(np.repeat(arr, 3, 2) if arr.shape[2] == 1 else arr)
    if kind == 3:  # document / screenshot-like
        im = Image.new("RGB", (w, h), (255, 255, 255) if rng.random() < 0.7 else (30, 30, 35))
        d = ImageDraw.Draw(im)
        ink = (20, 20, 20) if im.getpixel((0, 0))[0] > 128 else (230, 230, 230)
        for _ in range(int(rng.integers(5, 40))):
            x, y = int(rng.integers(0, w)), int(rng.integers(0, h))
            d.text((x, y), "".join(rng.choice(list("abcdefghij klmnop 0123"), 20)), fill=ink)
        for _ in range(int(rng.integers(0, 4))):
            x, y = int(rng.integers(0, w)), int(rng.integers(0, h))
            d.rectangle((x, y, x + int(rng.integers(20, 200)), y + int(rng.integers(10, 80))),
                        outline=ink, fill=tuple(int(v) for v in rng.integers(0, 256, 3)))
        return im
    if kind == 4:  # random shapes on a background
        im = Image.new("RGB", (w, h), tuple(int(v) for v in rng.integers(0, 256, 3)))
        d = ImageDraw.Draw(im)
        for _ in range(int(rng.integers(1, 12))):
            x, y = int(rng.integers(0, w)), int(rng.integers(0, h))
            r = int(rng.integers(10, max(11, min(w, h) // 2)))
            f = tuple(int(v) for v in rng.integers(0, 256, 3))
            (d.ellipse if rng.random() < 0.5 else d.rectangle)((x - r, y - r, x + r, y + r), fill=f)
        return im
    if kind == 5:  # dark image with a faint blob (fundus-like failure mode)
        arr = np.zeros((h, w, 3), dtype=np.float64)
        yy, xx = np.mgrid[0:h, 0:w]
        cx, cy, r = rng.uniform(0.2, 0.8) * w, rng.uniform(0.2, 0.8) * h, rng.uniform(0.05, 0.3) * min(w, h)
        blob = np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / (2 * r * r))
        arr += blob[:, :, None] * rng.uniform(10, 120, 3)
        return Image.fromarray(np.clip(arr + rng.normal(0, 3, arr.shape), 0, 255).astype(np.uint8))
    # checkerboard / stripes
    s = int(rng.integers(4, 60))
    yy, xx = np.mgrid[0:h, 0:w]
    m = ((xx // s + yy // s) % 2) if rng.random() < 0.5 else ((xx // s) % 2)
    a, b = rng.integers(0, 256, 3), rng.integers(0, 256, 3)
    return Image.fromarray(np.where(m[:, :, None] == 1, a, b).astype(np.uint8))


def main():
    canon = sys.argv[1]
    n = int(sys.argv[2]) if len(sys.argv) > 2 else 2100
    rng = np.random.default_rng(42)
    out = os.path.join(canon, "gate", "synthetic")
    os.makedirs(out, exist_ok=True)
    rows = []
    for k in range(n):
        im = synth(rng, k)
        rel = f"gate/synthetic/{k:05d}.jpg"
        Image.fromarray(P.to_uint8(P.gate_canvas(P.load_rgb(im)))).save(os.path.join(canon, rel), quality=95)
        split = "test" if k % 10 == 0 else ("val" if k % 10 == 1 else "train")
        rows.append(dict(source="synthetic", id=f"{k:05d}", split=split, gate_path=rel, gate_label=2))
    idx_path = os.path.join(canon, "index_gate.csv")
    idx = pd.read_csv(idx_path, dtype={"id": str})
    idx = idx[idx.source != "synthetic"]
    pd.concat([idx, pd.DataFrame(rows)], ignore_index=True).to_csv(idx_path, index=False)
    print("added", len(rows))


if __name__ == "__main__":
    main()
