"""Canonical image preprocessing for OpthaAI.

This file is the reference implementation. The browser implementation in
web/src/lib/preprocess.ts must produce the same tensors (max abs difference
below 1e-4 after normalization). Both implementations use the same exact,
deterministic algorithms so that the models see identical inputs during
training and in the browser:

* area_resize: separable box filter ("area" interpolation). For an output
  index o the source interval is [o*s, (o+1)*s) with s = src_len / dst_len.
  Each source pixel i contributes overlap([i, i+1), interval) / s.
  Computation is done in float64 on 0..255 values.
* round_half_up(x) = floor(x + 0.5)  (never Python's banker's rounding).

Pipelines
---------
fundus (384x384): crop to the circular field of view (FOV) found on a
    256 px thumbnail, fit the crop into a 384x384 black square keeping the
    aspect ratio, ImageNet normalisation.
oct (256x256): luminance Y = 0.299 R + 0.587 G + 0.114 B, squash the whole
    image to 256x256, replicate to 3 channels, ImageNet normalisation.
gate (224x224): squash the whole RGB image to 224x224, ImageNet
    normalisation.

By Dr. Saad Islam
"""
from __future__ import annotations

import math
from functools import lru_cache

import numpy as np
from PIL import Image, ImageOps
from scipy import sparse

MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float64)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float64)

FUNDUS_SIZE = 384
OCT_SIZE = 256
GATE_SIZE = 224
THUMB_LONG_SIDE = 256


def round_half_up(x: float) -> int:
    return int(math.floor(x + 0.5))


@lru_cache(maxsize=256)
def area_weights(src: int, dst: int) -> sparse.csr_matrix:
    """(dst x src) sparse matrix of area-interpolation weights."""
    s = src / dst
    rows, cols, vals = [], [], []
    for o in range(dst):
        a = o * s
        b = (o + 1) * s
        i0 = int(math.floor(a))
        i1 = min(int(math.ceil(b)), src)
        for i in range(i0, i1):
            ov = min(b, i + 1) - max(a, i)
            if ov > 0:
                rows.append(o)
                cols.append(i)
                vals.append(ov / s)
    return sparse.csr_matrix((vals, (rows, cols)), shape=(dst, src), dtype=np.float64)


def area_resize(img: np.ndarray, dst_w: int, dst_h: int) -> np.ndarray:
    """Resize HxWxC (or HxW) float64 array with area interpolation.

    Horizontal pass first, then vertical pass (same order as the JS code).
    """
    squeeze = img.ndim == 2
    if squeeze:
        img = img[:, :, None]
    h, w, c = img.shape
    wx = area_weights(w, dst_w)  # dst_w x w
    wy = area_weights(h, dst_h)  # dst_h x h
    out = np.empty((dst_h, dst_w, c), dtype=np.float64)
    for ch in range(c):
        tmp = (wx @ img[:, :, ch].T).T  # h x dst_w
        out[:, :, ch] = wy @ tmp  # dst_h x dst_w
    return out[:, :, 0] if squeeze else out


def load_rgb(path_or_img) -> np.ndarray:
    """Decode to HxWx3 float64 in 0..255, applying EXIF orientation (as browsers do)."""
    im = path_or_img if isinstance(path_or_img, Image.Image) else Image.open(path_or_img)
    im = ImageOps.exif_transpose(im)
    im = im.convert("RGB")
    return np.asarray(im, dtype=np.float64)


def fundus_fov_box(rgb: np.ndarray) -> tuple[int, int, int, int]:
    """Return (x0, y0, x1, y1) of the field of view in original pixel coordinates."""
    h, w, _ = rgb.shape
    long_side = max(w, h)
    tw = max(1, round_half_up(w * THUMB_LONG_SIDE / long_side))
    th = max(1, round_half_up(h * THUMB_LONG_SIDE / long_side))
    thumb = area_resize(rgb, tw, th)
    m = thumb.max(axis=2)
    flat = np.sort(m.reshape(-1))
    p99 = flat[int(math.floor(0.99 * (flat.size - 1)))]
    t = min(40.0, max(8.0, 0.1 * p99))
    mask = m > t
    row_in = np.nonzero(mask.sum(axis=1) > 0.05 * tw)[0]
    col_in = np.nonzero(mask.sum(axis=0) > 0.05 * th)[0]
    if row_in.size == 0 or col_in.size == 0:
        return 0, 0, w, h
    x0, x1 = int(col_in[0]), int(col_in[-1])
    y0, y1 = int(row_in[0]), int(row_in[-1])
    if (x1 - x0 + 1) < 0.25 * tw or (y1 - y0 + 1) < 0.25 * th:
        return 0, 0, w, h
    X0 = int(math.floor(x0 * w / tw))
    X1 = min(w, int(math.ceil((x1 + 1) * w / tw)))
    Y0 = int(math.floor(y0 * h / th))
    Y1 = min(h, int(math.ceil((y1 + 1) * h / th)))
    return X0, Y0, X1, Y1


def fundus_canvas(rgb: np.ndarray, size: int = FUNDUS_SIZE) -> np.ndarray:
    """FOV crop + aspect-preserving fit into a black size x size square (0..255 float64)."""
    x0, y0, x1, y1 = fundus_fov_box(rgb)
    crop = rgb[y0:y1, x0:x1]
    ch, cw = crop.shape[:2]
    s = max(cw, ch)
    nw = max(1, round_half_up(cw * size / s))
    nh = max(1, round_half_up(ch * size / s))
    small = area_resize(crop, nw, nh)
    out = np.zeros((size, size, 3), dtype=np.float64)
    ox = (size - nw) // 2
    oy = (size - nh) // 2
    out[oy:oy + nh, ox:ox + nw] = small
    return out


def oct_canvas(rgb: np.ndarray, size: int = OCT_SIZE) -> np.ndarray:
    y = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    g = area_resize(y, size, size)
    return np.repeat(g[:, :, None], 3, axis=2)


def gate_canvas(rgb: np.ndarray, size: int = GATE_SIZE) -> np.ndarray:
    return area_resize(rgb, size, size)


def normalize(canvas: np.ndarray) -> np.ndarray:
    """HxWx3 0..255 float -> 1x3xHxW float32 ImageNet-normalised tensor."""
    x = (canvas / 255.0 - MEAN) / STD
    return x.transpose(2, 0, 1)[None].astype(np.float32)


def preprocess(path_or_img, kind: str) -> np.ndarray:
    rgb = load_rgb(path_or_img)
    if kind == "fundus":
        return normalize(fundus_canvas(rgb))
    if kind == "oct":
        return normalize(oct_canvas(rgb))
    if kind == "gate":
        return normalize(gate_canvas(rgb))
    raise ValueError(kind)


def to_uint8(canvas: np.ndarray) -> np.ndarray:
    return np.clip(np.floor(canvas + 0.5), 0, 255).astype(np.uint8)
