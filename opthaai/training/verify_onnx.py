"""End-to-end check of the exported ONNX models on raw held-out test images.

Raw image -> canonical float preprocessing (no JPEG round trip) -> ONNX
Runtime -> calibrated probabilities from manifest.json. Reports AUCs that
should match evaluate.py (computed from cached features) within noise.

Usage: python verify_onnx.py RAW_DIR MODELS_DIR

By Dr. Saad Islam
"""
from __future__ import annotations

import glob
import io
import json
import os
import sys

import numpy as np
import onnxruntime as ort
import pyarrow.parquet as pq
from PIL import Image
from sklearn.metrics import roc_auc_score

import preprocess as P


def run(sess, kind, img):
    x = P.preprocess(img, kind)
    return sess.run(None, {"input": x})


def main():
    raw, models = sys.argv[1], sys.argv[2]
    man = json.load(open(os.path.join(models, "manifest.json")))
    so = ort.SessionOptions()
    so.intra_op_num_threads = int(os.environ.get("THREADS", "4"))
    S = {k: ort.InferenceSession(os.path.join(models, f"{k}.onnx"), so, providers=["CPUExecutionProvider"])
         for k in ("gate", "fundus", "oct")}
    report = {}

    def calib(kind, logits):
        ts = man["models"][kind]["tasks"]
        return {t["key"]: 1 / (1 + np.exp(-(t["calibration"]["a"] * logits[i] + t["calibration"]["b"])))
                for i, t in enumerate(ts)}

    # OCT: Kermany official test set (1000 images, 250 per class)
    t = pq.read_table(glob.glob(f"{raw}/kermany/data/test-*.parquet")[0])
    labs, imgs = t.column("label").to_pylist(), t.column("image").to_pylist()
    probs, gate_ok = [], 0
    for im, l in zip(imgs, labs):
        img = Image.open(io.BytesIO(im["bytes"]))
        g = run(S["gate"], "gate", img)[0][0]
        gate_ok += int(np.argmax(g) == 1)
        probs.append(calib("oct", run(S["oct"], "oct", img)[0][0]))
    labs = np.array(labs)
    names = ["CNV", "DME", "DRUSEN", "NORMAL"]
    r = {"n": len(labs), "gate_oct_rate": gate_ok / len(labs)}
    for key, cls in (("cnv", 0), ("dme", 1), ("drusen", 2)):
        r[f"auc_{key}"] = float(roc_auc_score(labs == cls, [p[key] for p in probs]))
    r["auc_abnormal"] = float(roc_auc_score(labs != 3, [p["abnormal"] for p in probs]))
    pred4 = [int(np.argmax([p["cnv"], p["dme"], p["drusen"], 1 - p["abnormal"]])) for p in probs]
    r["acc_4class"] = float(np.mean(np.array(pred4) == labs))
    report["kermany_test"] = r
    print("kermany", json.dumps(r), flush=True)

    # Fundus: Messidor-2 (external, never trained on), DR any / referable
    n_max = int(os.environ.get("MESSIDOR_N", "600"))
    ys, pd_, pg, gate_ok = [], [], [], 0
    for f in sorted(glob.glob(f"{raw}/messidor2/data/*.parquet")):
        pf = pq.ParquetFile(f)
        for b in pf.iter_batches(batch_size=16, columns=["image", "label"]):
            for im, l in zip(b.column("image").to_pylist(), b.column("label").to_pylist()):
                if len(ys) >= n_max:
                    break
                img = Image.open(io.BytesIO(im["bytes"]))
                g = run(S["gate"], "gate", img)[0][0]
                gate_ok += int(np.argmax(g) == 0)
                lo, cam, gl = run(S["fundus"], "fundus", img)
                pd_.append(calib("fundus", lo[0])["dr"])
                e = np.exp(gl[0] - gl[0].max())
                pg.append(e / e.sum())
                ys.append(int(l))
    ys = np.array(ys)
    pg = np.array(pg)
    from sklearn.metrics import cohen_kappa_score
    r = {"n": int(len(ys)), "gate_fundus_rate": gate_ok / len(ys),
         "auc_any_dr": float(roc_auc_score(ys >= 1, pd_)),
         "auc_referable_dr": float(roc_auc_score(ys >= 2, pg[:, 2:].sum(1))),
         "qwk": float(cohen_kappa_score(ys, pg.argmax(1), weights="quadratic"))}
    report["messidor2"] = r
    print("messidor2", json.dumps(r), flush=True)

    # Glaucoma: AIROGS-light official test set
    ys, pgl = [], []
    for cls in ("rg", "nrg"):
        for p in sorted(glob.glob(f"{raw}/airogs/test set/{cls}/*.png"))[: int(os.environ.get("AIROGS_N", "385"))]:
            lo = run(S["fundus"], "fundus", Image.open(p))[0][0]
            pgl.append(calib("fundus", lo)["glaucoma"])
            ys.append(int(cls == "rg"))
    r = {"n": len(ys), "auc_glaucoma": float(roc_auc_score(ys, pgl))}
    report["airogs_test"] = r
    print("airogs", json.dumps(r), flush=True)
    with open(os.path.join(models, "..", "..", "..", "training", "verify_report.json"), "w") as f:
        json.dump(report, f, indent=1)


if __name__ == "__main__":
    main()
