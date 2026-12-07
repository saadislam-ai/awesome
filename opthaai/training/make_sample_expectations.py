"""Expected results of the website's sample images, for the browser e2e test.

Usage: python make_sample_expectations.py WEB_DIR

Reads WEB_DIR/public/models/manifest.json, loads the ONNX models it names
(the "file" field, content-hashed names) from WEB_DIR/public/models and
analyses every manifest sample image (WEB_DIR/public/<file>) the way the
browser does:

* decoding and preprocessing with preprocess.py (load_rgb, then the gate,
  fundus or OCT pipeline), the reference the browser port matches;
* the gate picks the modality when its top label is fundus or oct with a
  softmax of at least gate.min_confidence; otherwise the sample's own
  modality is used (the website does the same for samples);
* per task p = sigmoid(a * z + b) and the band: Low below thresholds.screen,
  Possible from screen up to below thresholds.high, Likely from high up;
* the summary: the band of the "abnormal" task and the overall band shown at
  the top of the result (web/src/lib/results.ts, the same rule as
  evaluate.py overall_band()): the band of "abnormal", raised to Likely when
  any single condition (experimental or not) is Likely. A condition in the
  Possible band does not raise it; it is listed as a borderline finding
  ("borderline": keys, non-experimental first, highest probability first).
  Without an "abnormal" task the overall band is the highest condition band.

The same is done for the test-only images listed in
WEB_DIR/tests/fixtures/extra-samples.json (if present; "file" relative to
WEB_DIR), written under "extra_samples": photos with a borderline finding,
or a finding that needs care sooner than the advice of the overall result,
which no gallery sample has (with the "next_step_urgency" the file gives).
The e2e test uploads them like a reader would, so the gate must be confident
about their modality.

Writes WEB_DIR/tests/fixtures/sample-expectations.json with the manifest
version and model file names. The e2e test (web/tests/e2e.mjs) loads each
sample through the real page and compares. With trained models it fails
when this file is missing or was made for another manifest version or other
model files (E2E_ALLOW_STALE=1 skips instead), so run this again after every
make_manifest.py.

By Dr. Saad Islam
"""
from __future__ import annotations

import json
import math
import os
import sys

import numpy as np
import onnxruntime as ort

import preprocess as P

BANDS = ("low", "possible", "likely")
# Probabilities within this distance of a threshold may land in either
# neighbouring band in the browser (JPEG decoding and float differences).
BAND_MARGIN = 0.01


def sigmoid(z: float) -> float:
    if z >= 0:
        return 1.0 / (1.0 + math.exp(-z))
    e = math.exp(z)
    return e / (1.0 + e)


def softmax(x: np.ndarray) -> np.ndarray:
    e = np.exp(x - x.max())
    return e / e.sum()


def band(p: float, thr: dict) -> str:
    if p >= thr["high"]:
        return "likely"
    if p >= thr["screen"]:
        return "possible"
    return "low"


def summary(tasks: list[dict], results: dict) -> dict:
    """Overall band as on the result screen (web/src/lib/results.ts, evaluate.py overall_band())."""
    abnormal = results.get("abnormal")
    diseases = [t for t in tasks if t["key"] != "abnormal"]
    likely = [t for t in diseases if results[t["key"]]["band"] == "likely"]
    borderline = sorted((t for t in diseases if results[t["key"]]["band"] == "possible"),
                        key=lambda t: (bool(t.get("experimental")), -results[t["key"]]["p"]))
    if abnormal:
        base = abnormal["band"]
        overall = "likely" if likely else base
    else:
        base = None
        overall = max((results[t["key"]]["band"] for t in diseases), key=BANDS.index, default="low")
    raised = bool(abnormal) and overall != base
    return {"abnormal_band": base, "band": overall, "raised_by_condition": raised,
            "raised_by": [t["key"] for t in likely] if raised else [],
            "borderline": [t["key"] for t in borderline]}


def safe_join(base: str, rel: str) -> str:
    """base/rel for a relative manifest path that stays inside base."""
    path = os.path.normpath(os.path.join(base, rel))
    if os.path.isabs(rel) or not path.startswith(os.path.normpath(base) + os.sep):
        sys.exit(f"manifest path escapes {base}: {rel}")
    return path


class Model:
    def __init__(self, models_dir: str, spec: dict):
        self.file = spec["file"]
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 1  # leave the CPU to training
        opts.inter_op_num_threads = 1
        self.sess = ort.InferenceSession(safe_join(models_dir, self.file), opts, providers=["CPUExecutionProvider"])
        self.input = spec.get("input", "input")

    def run(self, x: np.ndarray, names: list[str]) -> dict:
        return dict(zip(names, (np.asarray(r, dtype=np.float64).reshape(-1)
                                for r in self.sess.run(names, {self.input: x}))))


def check_contract(man: dict) -> None:
    norm = man.get("normalization", {})
    if not (np.allclose(norm.get("mean", []), P.MEAN) and np.allclose(norm.get("std", []), P.STD)):
        sys.exit("manifest normalization differs from preprocess.py")
    sizes = {"gate": (man["gate"], P.GATE_SIZE), "fundus": (man["models"]["fundus"], P.FUNDUS_SIZE),
             "oct": (man["models"]["oct"], P.OCT_SIZE)}
    for k, (spec, size) in sizes.items():
        if spec.get("size") != size or spec.get("pipeline", k) != k:
            sys.exit(f"manifest {k}: size {spec.get('size')} / pipeline {spec.get('pipeline')} differ from preprocess.py")


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    web = sys.argv[1]
    public = os.path.join(web, "public")
    models_dir = os.path.join(public, "models")
    man = json.load(open(os.path.join(models_dir, "manifest.json")))
    check_contract(man)
    if man.get("stub"):
        print("note: the manifest is a stub (random demo models); the e2e test skips these expectations")

    gate_spec = man["gate"]
    gate = Model(models_dir, gate_spec)
    labels = gate_spec["labels"]
    min_conf = float(gate_spec.get("min_confidence", 0.6))
    models = {k: Model(models_dir, man["models"][k]) for k in ("fundus", "oct")}

    out = {
        "generator": "training/make_sample_expectations.py",
        "author": "By Dr. Saad Islam",
        "manifest_version": man["version"],
        "manifest_stub": bool(man.get("stub")),
        "model_files": {"gate": gate.file, **{k: m.file for k, m in models.items()}},
        "band_margin": BAND_MARGIN,
        "note": ("Expected results of the manifest samples, computed in Python (preprocess.py + ONNX Runtime) "
                 "for the manifest version and model files above. The e2e test fails when the served trained "
                 "manifest has another version or other model files. Bands: Low < screen <= Possible < high <= Likely."),
        "samples": {},
    }
    extra_path = os.path.join(web, "tests", "fixtures", "extra-samples.json")
    extra = json.load(open(extra_path))["samples"] if os.path.exists(extra_path) else []
    jobs = [("samples", public, s) for s in man.get("samples", [])] + [("extra_samples", web, s) for s in extra]
    if extra:
        out["extra_samples"] = {}
    for group, base, s in jobs:
        path = safe_join(base, s["file"])
        img = P.load_rgb(path)
        g = gate.run(P.normalize(P.gate_canvas(img)), [gate_spec.get("output", "logits")])
        probs = softmax(next(iter(g.values())))
        top = int(np.argmax(probs))
        label, conf = labels[top], float(probs[top])
        suggested = label if label in ("fundus", "oct") and conf >= min_conf else None
        if group == "extra_samples" and (suggested != s["modality"] or conf < min_conf + BAND_MARGIN):
            sys.exit(f"{s['file']}: the gate is not clearly confident that this is {s['modality']} ({label} {conf:.3f})")
        kind = suggested or s["modality"]
        spec = man["models"][kind]
        canvas = P.fundus_canvas(img) if kind == "fundus" else P.oct_canvas(img)
        names = [spec["outputs"]["logits"]] + ([spec["outputs"]["grade"]] if spec["outputs"].get("grade") else [])
        res = models[kind].run(P.normalize(canvas), names)
        logits = res[spec["outputs"]["logits"]]
        tasks = {}
        for i, t in enumerate(spec["tasks"]):
            cal = t.get("calibration") or {"a": 1.0, "b": 0.0}
            p = sigmoid(cal["a"] * float(logits[i]) + cal["b"])
            tasks[t["key"]] = {"p": round(p, 6), "band": band(p, t["thresholds"]),
                               "logit": round(float(logits[i]), 6), "experimental": bool(t.get("experimental"))}
        entry = {
            "file_name": os.path.basename(s["file"]),
            "sample_modality": s["modality"],
            "gate": {"label": label, "confidence": round(conf, 6), "min_confidence": min_conf,
                     "confident": suggested is not None,
                     "probabilities": {l: round(float(v), 6) for l, v in zip(labels, probs)}},
            "modality": kind,
            "modality_source": "gate" if suggested else "sample",
            "tasks": tasks,
            "summary": summary(spec["tasks"], tasks),
        }
        if spec["outputs"].get("grade") and spec.get("grade"):
            gp = softmax(res[spec["outputs"]["grade"]])
            entry["dr_grade"] = {"labels": spec["grade"]["labels"], "probabilities": [round(float(v), 6) for v in gp],
                                 "most_likely": spec["grade"]["labels"][int(np.argmax(gp))]}
        if group == "extra_samples":
            entry["next_step_urgency"] = s.get("next_step_urgency")
        out[group][s["file"]] = entry
        flagged = ", ".join(f"{k} {v['p']:.3f} {v['band']}" for k, v in tasks.items() if v["band"] != "low") or "none"
        border = ", ".join(entry["summary"]["borderline"]) or "none"
        print(f"{s['file']}: gate {label} {conf:.3f} -> {kind}; summary {entry['summary']['band']}; "
              f"flagged: {flagged}; borderline: {border}")

    dst_dir = os.path.join(web, "tests", "fixtures")
    os.makedirs(dst_dir, exist_ok=True)
    dst = os.path.join(dst_dir, "sample-expectations.json")
    tmp = dst + ".tmp"
    with open(tmp, "w") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    os.replace(tmp, dst)
    print("wrote", dst, "for manifest version", man["version"])


if __name__ == "__main__":
    main()
