"""Create preprocessing parity fixtures for the browser implementation.

Writes PNG test images plus expected.json into web/tests/fixtures. The web
test suite decodes the PNGs (lossless, so decoding is identical), runs the
TypeScript preprocessing and compares against the values recorded here.

By Dr. Saad Islam
"""
from __future__ import annotations

import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

import preprocess as P

N_SAMPLES = 2000


def sample_indices(n: int) -> list[int]:
    return [(k * 7919 + 13) % n for k in range(N_SAMPLES)]


def describe(t: np.ndarray) -> dict:
    flat = t.reshape(-1).astype(np.float64)
    idx = sample_indices(flat.size)
    return {
        "shape": list(t.shape),
        "channel_means": [float(t[0, c].mean()) for c in range(3)],
        "sum": float(flat.sum()),
        "sample_indices": idx,
        "sample_values": [float(flat[i]) for i in idx],
    }


def synthetic_images(out: str) -> list[str]:
    rng = np.random.default_rng(7)
    names = []
    # Off-centre bright disc with noise and a bright label in the corner.
    im = Image.new("RGB", (517, 389), (3, 2, 4))
    d = ImageDraw.Draw(im)
    d.ellipse((90, 20, 450, 380), fill=(190, 90, 40))
    d.ellipse((300, 160, 350, 210), fill=(250, 220, 150))
    d.rectangle((0, 0, 40, 8), fill=(255, 255, 255))
    a = np.asarray(im).astype(np.int16) + rng.integers(-6, 7, size=(389, 517, 3))
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(os.path.join(out, "synthetic_disc.png"))
    names.append("synthetic_disc.png")
    # Tiny RGBA image (upscaling path, alpha must be ignored).
    a = rng.integers(0, 256, size=(61, 97, 4)).astype(np.uint8)
    a[..., 3] = 255
    a[10:20, 10:20, 3] = 128
    Image.fromarray(a, "RGBA").save(os.path.join(out, "tiny_rgba.png"))
    names.append("tiny_rgba.png")
    # Tall gradient image.
    y = np.linspace(0, 255, 500)[:, None, None]
    x = np.linspace(0, 255, 300)[None, :, None]
    a = np.concatenate([np.broadcast_to(y, (500, 300, 1)), np.broadcast_to(x, (500, 300, 1)),
                        np.broadcast_to((x + y) / 2, (500, 300, 1))], axis=2)
    Image.fromarray(a.astype(np.uint8)).save(os.path.join(out, "tall_gradient.png"))
    names.append("tall_gradient.png")
    # Completely black image (FOV fallback path).
    Image.new("RGB", (64, 48), (0, 0, 0)).save(os.path.join(out, "black.png"))
    names.append("black.png")
    return names


def model_outputs(models_dir: str, rgb: np.ndarray) -> dict:
    """Raw ONNX outputs for one fixture image (for end-to-end parity tests in JS)."""
    import onnxruntime as ort
    out = {}
    for kind, canvas in (("gate", P.gate_canvas), ("fundus", P.fundus_canvas), ("oct", P.oct_canvas)):
        sess = ort.InferenceSession(os.path.join(models_dir, f"{kind}.onnx"), providers=["CPUExecutionProvider"])
        res = sess.run(None, {"input": P.normalize(canvas(rgb))})
        names = [o.name for o in sess.get_outputs()]
        out[kind] = {n: np.asarray(r).reshape(-1).astype(float).round(6).tolist()
                     for n, r in zip(names, res) if n != "cam"}
    return out


def main():
    args = sys.argv[1:]
    models_dir = None
    if "--models" in args:
        i = args.index("--models")
        models_dir = args[i + 1]
        del args[i:i + 2]
    out = args[0]
    extra = args[1:]  # real images to convert to PNG fixtures
    os.makedirs(out, exist_ok=True)
    names = synthetic_images(out)
    for src in extra:
        im = Image.open(src)
        base = os.path.splitext(os.path.basename(src))[0] + ".png"
        if im.mode not in ("L", "RGB"):
            im = im.convert("RGB")
        if max(im.size) > 800:
            im.thumbnail((800, 800), Image.BILINEAR)
        im.save(os.path.join(out, base))
        names.append(base)

    # Model outputs: real photos must match within output_tolerance (logits).
    # The synthetic images (random noise, flat colours) push activations far
    # outside anything seen in training, where the WebAssembly and native
    # kernels round differently; they get a looser logit tolerance. Every
    # image must also match within probability_tolerance after calibration.
    expected = {"tolerance": 1e-4, "output_tolerance": 2e-3, "synthetic_output_tolerance": 3e-2,
                "probability_tolerance": 5e-3, "images": {}}
    synthetic = set(names[:4])
    for n in names:
        rgb = P.load_rgb(os.path.join(out, n))
        entry = {"width": rgb.shape[1], "height": rgb.shape[0], "fundus_box": list(P.fundus_fov_box(rgb)),
                 "synthetic": n in synthetic}
        entry["fundus"] = describe(P.normalize(P.fundus_canvas(rgb)))
        entry["oct"] = describe(P.normalize(P.oct_canvas(rgb)))
        entry["gate"] = describe(P.normalize(P.gate_canvas(rgb)))
        if models_dir:
            entry["outputs"] = model_outputs(models_dir, rgb)
        expected["images"][n] = entry
        print(n, entry["width"], entry["height"], entry["fundus_box"])
    with open(os.path.join(out, "expected.json"), "w") as f:
        json.dump(expected, f)
    print("wrote", os.path.join(out, "expected.json"))


if __name__ == "__main__":
    main()
