"""Recompute validation and test logits with the deployed pipeline.

The model tails are trained, and first evaluated, on cached features of the
stored canonical images (the preprocessed canvas saved as JPEG, quality 95).
The website instead runs the exported ONNX model on the float canvas computed
from the user's original image, with no JPEG round trip. The two paths give
slightly different logits (fundus: about 0.28 mean absolute difference), so
calibration, thresholds and every published metric must come from the
deployed path. This script runs every validation and test image listed in
CKPT_DIR/<model>_preds.npz through preprocess.py and ONNX Runtime on its raw
source image, exactly like verify_onnx.py and the browser, and

* keeps the original file as CKPT_DIR/<model>_preds_canon.npz (once),
* writes the deployed-path logits to CKPT_DIR/<model>_preds.npz (same arrays,
  same order, same labels), which evaluate.py then reads,
* writes CKPT_DIR/<model>_path_shift.json: per split and source, the mean
  absolute and mean signed logit difference between the two paths.

Usage: python -I deployed_logits.py RAW_DIR ONNX_DIR CKPT_DIR fundus|oct
       (WORKERS=4 sets the number of processes)

By Dr. Saad Islam
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import io  # noqa: E402
import json  # noqa: E402
import shutil  # noqa: E402
import time  # noqa: E402
from multiprocessing import Pool  # noqa: E402

import numpy as np  # noqa: E402
import onnxruntime as ort  # noqa: E402
from PIL import Image  # noqa: E402

import preprocess as P  # noqa: E402
from prepare_data import SOURCES, bounded_imap  # noqa: E402

SESS = None
OUT_NAMES: list[str] = []


def init(model_path: str):
    global SESS, OUT_NAMES
    so = ort.SessionOptions()
    so.intra_op_num_threads = 1
    so.inter_op_num_threads = 1
    SESS = ort.InferenceSession(model_path, so, providers=["CPUExecutionProvider"])
    OUT_NAMES = [o.name for o in SESS.get_outputs() if o.name in ("logits", "grade_logits")]


def run(item: dict):
    src = item.get("data") or item["path"]
    try:
        img = Image.open(io.BytesIO(src) if isinstance(src, (bytes, bytearray)) else src)
        out = dict(zip(OUT_NAMES, SESS.run(OUT_NAMES, {"input": P.preprocess(img, item["modality"])})))
    except Exception as e:  # report, do not hide
        return (item["source"], item["id"]), None, None, f"{type(e).__name__}: {e}"
    g = out.get("grade_logits")
    return (item["source"], item["id"]), out["logits"][0], (None if g is None else g[0]), None


def main():
    if len(sys.argv) != 5 or sys.argv[4] not in ("fundus", "oct"):
        sys.exit(__doc__)
    raw, onnx_dir, ckpt, kind = sys.argv[1:5]
    preds = os.path.join(ckpt, f"{kind}_preds.npz")
    canon = os.path.join(ckpt, f"{kind}_preds_canon.npz")
    if not os.path.exists(canon):
        shutil.copyfile(preds, canon)
        print("kept the JPEG-path predictions as", canon, flush=True)
    d = dict(np.load(canon, allow_pickle=True))
    want: dict[tuple[str, str], tuple[str, int]] = {}
    for part in ("val", "test"):
        for j, key in enumerate(zip(d[f"{part}_source"].astype(str), d[f"{part}_id"].astype(str))):
            if key in want:
                sys.exit(f"duplicate image {key} in {canon}")
            want[key] = (part, j)
    new = {f"{p}_logits": np.array(d[f"{p}_logits"], dtype=np.float32, copy=True) for p in ("val", "test")}
    has_grade = "val_grade_logits" in d
    if has_grade:
        new.update({f"{p}_grade_logits": np.array(d[f"{p}_grade_logits"], dtype=np.float32, copy=True)
                    for p in ("val", "test")})
    sources = sorted({s for s, _ in want})
    print(f"{kind}: {len(want)} images from {sources}", flush=True)

    def items():
        for s in sources:
            for it in SOURCES[s](raw):
                if (it["source"], it["id"]) in want:
                    slim = {k: it[k] for k in ("modality", "source", "id")}
                    slim["data" if it.get("data") is not None else "path"] = it.get("data") or it["path"]
                    yield slim

    done, errors, t0 = set(), [], time.time()
    workers = int(os.environ.get("WORKERS", "4"))
    with Pool(workers, initializer=init, initargs=(os.path.join(onnx_dir, f"{kind}.onnx"),)) as pool:
        for key, z, g, err in bounded_imap(pool, run, items()):
            if err:
                errors.append(f"{key}: {err}")
                continue
            part, j = want[key]
            new[f"{part}_logits"][j] = z
            if has_grade:
                new[f"{part}_grade_logits"][j] = g
            done.add(key)
            if len(done) % 500 == 0:
                print(f"  {len(done)}/{len(want)} in {time.time() - t0:.0f} s", flush=True)
    missing = sorted(set(want) - done)
    if errors or missing:
        sys.exit(f"deployed_logits FAILED: {len(errors)} error(s) {errors[:5]}, "
                 f"{len(missing)} image(s) not found {missing[:5]}")

    shift = {}
    for part in ("val", "test"):
        src = d[f"{part}_source"].astype(str)
        lab = d[f"{part}_labels"]
        diff = new[f"{part}_logits"].astype(np.float64) - d[f"{part}_logits"]
        for s in sorted(set(src)):
            m = (src == s)[:, None] & (lab >= 0)  # tasks with a known label only
            dd = diff[m]
            shift[f"{part}/{s}"] = {"n": int((src == s).sum()), "mean_abs": round(float(np.abs(dd).mean()), 4),
                                    "mean_signed": round(float(dd.mean()), 4),
                                    "max_abs": round(float(np.abs(dd).max()), 4)}
            print(f"  {part}/{s}: {shift[f'{part}/{s}']}", flush=True)
    out = dict(d)
    out.update(new)
    tmp = preds + ".tmp.npz"
    np.savez(tmp, **out)
    os.replace(tmp, preds)
    with open(os.path.join(ckpt, f"{kind}_path_shift.json"), "w") as f:
        json.dump({"model": kind, "note": "deployed path minus JPEG path, logits of tasks with a known label",
                   "sources": shift}, f, indent=1)
    print(f"wrote {preds} ({len(done)} images, {time.time() - t0:.0f} s)", flush=True)


if __name__ == "__main__":
    main()
