"""End-to-end check of the exported ONNX models on raw held-out test images.

Raw image -> canonical float preprocessing (no JPEG round trip) -> ONNX
Runtime -> calibrated probabilities (calibration from CKPT_DIR/<model>_metrics.json,
written by evaluate.py). For every test image it also compares the ONNX
logits with the logits evaluate.py used (CKPT_DIR/<model>_preds.npz, written
by deployed_logits.py with this same pipeline), because AUC alone would not
notice an offset that shifts every percentage: any difference beyond
rounding means the model files or the preprocessing changed after
evaluation. For information it also reports the difference to the logits of
the training path (cached features of the stored JPEG copies,
CKPT_DIR/<model>_preds_canon.npz). Writes training/verify_report.json and
exits with an error if a check fails.

Usage: python verify_onnx.py RAW_DIR ONNX_DIR CKPT_DIR [oct] [fundus]
       (no section names: run every section)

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
from sklearn.metrics import cohen_kappa_score, roc_auc_score

import preprocess as P
from models import FUNDUS_TASKS, OCT_TASKS

SECTIONS = {"oct", "fundus"}
# The reference logits come from the same raw-image ONNX path
# (deployed_logits.py), so only thread scheduling and float rounding may
# differ.
MAX_MEAN_LOGIT_DIFF = 1e-3
MAX_ABS_LOGIT_DIFF = 1e-2
# Sensitivity or specificity at the published thresholds may differ by this
# much (one image near a cut-off can flip on a rounding difference).
MAX_RATE_DIFF = 0.005
TASKS = {"fundus": FUNDUS_TASKS, "oct": OCT_TASKS}


def run(sess, kind, img):
    x = P.preprocess(img, kind)
    return sess.run(None, {"input": x})


def auc(y, s):
    y = np.asarray(y).astype(int)
    if y.min() == y.max():
        raise SystemExit(f"verify_onnx: only one class present ({len(y)} images), cannot compute an AUC")
    return float(roc_auc_score(y, s))


class Checker:
    def __init__(self, ckpt: str, kinds: list[str]):
        self.met = {k: json.load(open(os.path.join(ckpt, f"{k}_metrics.json")))["tasks"] for k in kinds}
        self.preds, self.canon = {}, {}
        for k in kinds:
            self.preds[k] = self._load(os.path.join(ckpt, f"{k}_preds.npz"))
            cp = os.path.join(ckpt, f"{k}_preds_canon.npz")
            self.canon[k] = self._load(cp) if os.path.exists(cp) else {}
        self.failures: list[str] = []

    @staticmethod
    def _load(path: str) -> dict:
        d = np.load(path, allow_pickle=True)
        return {(s, i): (z, y) for s, i, z, y in zip(d["test_source"].astype(str), d["test_id"].astype(str),
                                                     d["test_logits"], d["test_labels"])}

    def prob(self, kind: str, logits: np.ndarray) -> dict:
        res = {}
        for i, t in enumerate(TASKS[kind]):
            c = self.met[kind][t]["calibration"]
            res[t] = float(1 / (1 + np.exp(-(c["a"] * logits[i] + c["b"]))))
        return res

    def compare_logits(self, kind: str, source: str, ids: list[str], logits: list[np.ndarray]) -> dict:
        """Logit difference to the evaluate.py logits (all tasks) and, for
        information, to the training-path logits (tasks with a known label)."""
        diffs, jpeg = [], []
        for i, z in zip(ids, logits):
            ref = self.preds[kind].get((source, i))
            if ref is not None:
                diffs.append(np.abs(np.asarray(z, dtype=np.float64) - ref[0]))
            c = self.canon[kind].get((source, i))
            if c is not None:
                jpeg.append((np.asarray(z, dtype=np.float64) - c[0])[c[1] >= 0])
        if not diffs:
            self.failures.append(f"{kind}/{source}: no matching test ids in the predictions file")
            return {}
        if len(diffs) != len(ids):
            self.failures.append(f"{kind}/{source}: only {len(diffs)} of {len(ids)} images are in the predictions file")
        dd = np.stack(diffs)
        r = {"n_matched": len(diffs), "mean_abs_logit_diff": float(f"{dd.mean():.3g}"),
             "max_abs_logit_diff": float(f"{dd.max():.3g}")}
        if not (dd.mean() <= MAX_MEAN_LOGIT_DIFF and dd.max() <= MAX_ABS_LOGIT_DIFF):
            self.failures.append(f"{kind}/{source}: |logit diff| mean {dd.mean():.3g} max {dd.max():.3g} "
                                 f"(limits {MAX_MEAN_LOGIT_DIFF}, {MAX_ABS_LOGIT_DIFF})")
        if jpeg:
            jj = np.concatenate(jpeg)
            r["training_path"] = {"mean_abs_logit_diff": round(float(np.abs(jj).mean()), 4),
                                  "mean_signed_logit_diff": round(float(jj.mean()), 4)}
        return r

    def compare_rates(self, kind: str, task: str, source_name: str, y, p) -> dict:
        """Sensitivity and specificity at the published thresholds versus evaluate.py's per-source values."""
        th = self.met[kind][task]["thresholds"]
        y, p = np.asarray(y), np.asarray(p)
        got = {"sensitivity": float((p[y == 1] >= th["screen"]).mean()) if (y == 1).any() else None,
               "specificity": float((p[y == 0] < th["screen"]).mean()) if (y == 0).any() else None}
        ref = self.met[kind][task]["metrics"]["per_source"].get(source_name, {})
        out = {}
        for k, v in got.items():
            if v is None:
                continue
            out[k] = round(v, 4)
            if ref.get(k) is not None:
                out[k + "_evaluate"] = ref[k]
                if abs(v - ref[k]) > MAX_RATE_DIFF:
                    self.failures.append(f"{kind}/{task}/{source_name}: {k} {v:.3f} vs evaluate.py {ref[k]:.3f}")
        return out


def main():
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    raw, models, ckpt = sys.argv[1:4]
    sections = set(sys.argv[4:]) or set(SECTIONS)
    if not sections <= SECTIONS:
        sys.exit(f"unknown section(s) {sorted(sections - SECTIONS)}; use oct and/or fundus\n{__doc__}")
    so = ort.SessionOptions()
    so.intra_op_num_threads = int(os.environ.get("THREADS", "4"))
    kinds = [k for k in ("fundus", "oct") if k in sections]
    S = {k: ort.InferenceSession(os.path.join(models, f"{k}.onnx"), so, providers=["CPUExecutionProvider"])
         for k in ["gate"] + kinds}
    chk = Checker(ckpt, kinds)
    out_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "verify_report.json")
    report = json.load(open(out_path)) if os.path.exists(out_path) else {}
    if "oct" in sections:
        verify_oct(raw, S, chk, report)
    if "fundus" in sections:
        verify_fundus(raw, S, chk, report)
    report["failures"] = chk.failures
    with open(out_path, "w") as f:
        json.dump(report, f, indent=1, allow_nan=False)
    print("wrote", out_path)
    if chk.failures:
        sys.exit("verify_onnx FAILED:\n  " + "\n  ".join(chk.failures))
    print("all checks passed")


def verify_oct(raw, S, chk: Checker, report):
    # Kermany official test set (1000 images, 250 per class, patients not in training)
    labs, probs, logits, ids, gate_ok = [], [], [], [], 0
    i = 0
    for f in sorted(glob.glob(f"{raw}/kermany/data/test-*.parquet")):
        t = pq.read_table(f, columns=["label", "image"])
        for im, l in zip(t.column("image").to_pylist(), t.column("label").to_pylist()):
            img = Image.open(io.BytesIO(im["bytes"]))
            gate_ok += int(np.argmax(run(S["gate"], "gate", img)[0][0]) == 1)
            z = run(S["oct"], "oct", img)[0][0]
            logits.append(z)
            probs.append(chk.prob("oct", z))
            ids.append(f"test{i:04d}")
            labs.append(int(l))
            i += 1
    labs = np.array(labs)
    r = {"n": int(len(labs)), "gate_oct_rate": gate_ok / len(labs)}
    # Same label convention as prepare_data.py: Kermany CNV eyes are "unknown"
    # for drusen (they often have drusen too), so they are left out of the
    # drusen negatives, exactly as in evaluate.py.
    name = "Kermany 2018 OCT"
    for key, cls in (("cnv", 0), ("dme", 1), ("drusen", 2)):
        keep = labs != 0 if key == "drusen" else np.ones(len(labs), bool)
        y = (labs[keep] == cls).astype(int)
        p = [pr[key] for pr, k in zip(probs, keep) if k]
        r[f"auc_{key}"] = round(auc(y, p), 4)
        r[f"rates_{key}"] = chk.compare_rates("oct", key, name, y, p)
    y = (labs != 3).astype(int)
    p = [pr["abnormal"] for pr in probs]
    r["auc_abnormal"] = round(auc(y, p), 4)
    r["rates_abnormal"] = chk.compare_rates("oct", "abnormal", name, y, p)
    r["logits"] = chk.compare_logits("oct", "kermany", ids, logits)
    if r["gate_oct_rate"] < 0.98:
        chk.failures.append(f"oct: gate recognised only {r['gate_oct_rate']:.3f} of Kermany test scans as OCT")
    report["kermany_test"] = r
    print("kermany", json.dumps(r), flush=True)


def verify_fundus(raw, S, chk: Checker, report):
    # Messidor-2 (external, never trained on): every image, DR any / referable
    ys, pdr, pg, logits, ids, gate_ok = [], [], [], [], [], 0
    i = 0
    for f in sorted(glob.glob(f"{raw}/messidor2/data/*.parquet")):
        pf = pq.ParquetFile(f)
        for b in pf.iter_batches(batch_size=16, columns=["label", "image"]):
            for im, l in zip(b.column("image").to_pylist(), b.column("label").to_pylist()):
                img = Image.open(io.BytesIO(im["bytes"]))
                gate_ok += int(np.argmax(run(S["gate"], "gate", img)[0][0]) == 0)
                lo, _cam, gl = run(S["fundus"], "fundus", img)
                logits.append(lo[0])
                ids.append(f"{i:05d}")
                pdr.append(chk.prob("fundus", lo[0])["dr"])
                e = np.exp(gl[0] - gl[0].max())
                pg.append(e / e.sum())
                ys.append(int(l))
                i += 1
    ys, pg = np.array(ys), np.array(pg)
    r = {"n": int(len(ys)), "grade_counts": np.bincount(ys, minlength=5).tolist(),
         "gate_fundus_rate": gate_ok / len(ys),
         "auc_any_dr": round(auc(ys >= 1, pdr), 4),
         "auc_referable_dr": round(auc(ys >= 2, pg[:, 2:].sum(1)), 4),
         "qwk": round(float(cohen_kappa_score(ys, pg.argmax(1), weights="quadratic")), 4),
         "rates_dr": chk.compare_rates("fundus", "dr", "Messidor-2", (ys >= 1).astype(int), pdr),
         "logits": chk.compare_logits("fundus", "messidor2", ids, logits)}
    if r["gate_fundus_rate"] < 0.98:
        chk.failures.append(f"fundus: gate recognised only {r['gate_fundus_rate']:.3f} of Messidor-2 photos as fundus")
    report["messidor2"] = r
    print("messidor2", json.dumps(r), flush=True)

    # Glaucoma: EyePACS-AIROGS-light official test set (all images)
    ys, pgl, logits, ids = [], [], [], []
    for cls in ("rg", "nrg"):
        for pth in sorted(glob.glob(f"{raw}/airogs/test set/{cls}/*.png")):
            lo = run(S["fundus"], "fundus", Image.open(pth))[0][0]
            logits.append(lo)
            ids.append(os.path.splitext(os.path.basename(pth))[0])
            pgl.append(chk.prob("fundus", lo)["glaucoma"])
            ys.append(int(cls == "rg"))
    r = {"n": len(ys), "auc_glaucoma": round(auc(ys, pgl), 4),
         "rates_glaucoma": chk.compare_rates("fundus", "glaucoma", "EyePACS-AIROGS-light", ys, pgl),
         "logits": chk.compare_logits("fundus", "airogs", ids, logits)}
    report["airogs_test"] = r
    print("airogs", json.dumps(r), flush=True)


if __name__ == "__main__":
    main()
