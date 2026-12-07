"""Calibrate, choose risk thresholds on validation data and measure test performance.

* Calibration: per-task Platt scaling p = sigmoid(a*z + b) fitted on validation logits.
* Thresholds (on calibrated p, validation data):
    screen = highest threshold with sensitivity >= 0.90
    high   = lowest threshold with specificity >= 0.95 (never below screen)
* Test metrics: ROC AUC with stratified bootstrap 95% CI, sensitivity and
  specificity at the screening threshold, per-source AUCs, DR grade quadratic
  weighted kappa.

Usage: python evaluate.py fundus|oct CKPT_DIR

By Dr. Saad Islam
"""
from __future__ import annotations

import json
import os
import sys

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import cohen_kappa_score, roc_auc_score

from models import FUNDUS_TASKS, OCT_TASKS, DR_GRADES

SOURCE_NAMES = {
    "odir": "ODIR-5K", "aptos": "APTOS 2019", "eyepacs": "EyePACS", "idrid": "IDRiD",
    "messidor2": "Messidor-2", "airogs": "EyePACS-AIROGS-light", "peacein": "Fundus multi-source (INFINITY)",
    "rfmid": "RFMiD", "kermany": "Kermany 2018 OCT", "octdl": "OCTDL",
}


def sigmoid(x):
    return 1.0 / (1.0 + np.exp(-x))


def platt(z, y):
    if (y == 1).sum() < 10 or (y == 0).sum() < 10:
        return 1.0, 0.0
    lr = LogisticRegression(C=100.0, max_iter=1000)
    lr.fit(z.reshape(-1, 1), y)
    a, b = float(lr.coef_[0, 0]), float(lr.intercept_[0])
    if a <= 0.05:  # degenerate fit: keep the raw sigmoid
        return 1.0, 0.0
    return a, b


# Bands must never contradict the probability shown next to them: a
# calibrated probability of 50 percent or more is never "Low", 90 percent or
# more is always "Likely", "Likely" always means at least 50 percent and
# "Possible" starts at 5 percent at the lowest.
SCREEN_RANGE = (0.05, 0.5)
HIGH_RANGE = (0.5, 0.9)


def thresholds(p, y):
    """Screen and high thresholds on calibrated validation probabilities.

    screen: about 90 percent sensitivity; high: about 95 percent specificity.
    When the validation classes barely overlap, the 95 percent specificity
    point lies below the 90 percent sensitivity point; then the lower of the
    two is used for screen (sensitivity is at least 90 percent there too) and
    the higher for high. Both are then clamped to SCREEN_RANGE / HIGH_RANGE.
    Returns (screen, high, raw) where raw holds the unclamped operating points.
    """
    pos, neg = np.sort(p[y == 1]), np.sort(p[y == 0])
    if len(pos) < 5 or len(neg) < 5:
        return 0.3, 0.7, None
    # sensitivity >= 0.9  <=> at most 10% of positives below threshold
    sens90 = float(pos[int(np.floor(0.10 * len(pos)))])
    # specificity >= 0.95 <=> at least 95% of negatives below threshold
    k = min(len(neg) - 1, int(np.ceil(0.95 * len(neg))))
    spec95 = float(np.nextafter(neg[k - 1], 1.0)) if k >= 1 else float(neg[0])
    screen = min(max(min(sens90, spec95), SCREEN_RANGE[0]), SCREEN_RANGE[1])
    high = min(max(max(sens90, spec95), HIGH_RANGE[0]), HIGH_RANGE[1])
    high = max(high, screen)
    return round(screen, 4), round(high, 4), {"sens90": round(sens90, 4), "spec95": round(spec95, 4)}


def boot_auc(y, s, n=1000, seed=0):
    rng = np.random.default_rng(seed)
    pi, ni = np.nonzero(y == 1)[0], np.nonzero(y == 0)[0]
    vals = []
    for _ in range(n):
        idx = np.concatenate([rng.choice(pi, len(pi)), rng.choice(ni, len(ni))])
        vals.append(roc_auc_score(y[idx], s[idx]))
    return [round(float(np.percentile(vals, 2.5)), 4), round(float(np.percentile(vals, 97.5)), 4)]


def main():
    modality, ckpt = sys.argv[1], sys.argv[2]
    tasks = FUNDUS_TASKS if modality == "fundus" else OCT_TASKS
    d = np.load(os.path.join(ckpt, f"{modality}_preds.npz"), allow_pickle=True)
    vz, vy, vs = d["val_logits"], d["val_labels"], d["val_source"]
    tz, ty, ts = d["test_logits"], d["test_labels"], d["test_source"]
    out = {"tasks": {}}
    for j, t in enumerate(tasks):
        vm, tm = vy[:, j] >= 0, ty[:, j] >= 0
        a, b = platt(vz[vm, j], vy[vm, j])
        vp = sigmoid(a * vz[vm, j] + b)
        screen, high, raw = thresholds(vp, vy[vm, j])
        tp = sigmoid(a * tz[tm, j] + b)
        yt = ty[tm, j]
        n_pos, n_neg = int((yt == 1).sum()), int((yt == 0).sum())
        rec = {"calibration": {"a": round(a, 5), "b": round(b, 5)},
               "thresholds": {"screen": screen, "high": high},
               "val": {"n_pos": int((vy[vm, j] == 1).sum()), "n_neg": int((vy[vm, j] == 0).sum()),
                       "operating_points": raw},
               "metrics": {"auc": None, "auc_ci": None, "sensitivity": None, "specificity": None,
                           "sensitivity_high": None, "specificity_high": None,
                           "n_pos": n_pos, "n_neg": n_neg, "test_sets": [], "per_source": {}}}
        if n_pos >= 5 and n_neg >= 5:
            m = rec["metrics"]
            m["auc"] = round(float(roc_auc_score(yt, tp)), 4)
            m["auc_ci"] = boot_auc(yt, tp)
            m["sensitivity"] = round(float((tp[yt == 1] >= screen).mean()), 4)
            m["specificity"] = round(float((tp[yt == 0] < screen).mean()), 4)
            m["sensitivity_high"] = round(float((tp[yt == 1] >= high).mean()), 4)
            m["specificity_high"] = round(float((tp[yt == 0] < high).mean()), 4)
            srcs = sorted(set(ts[tm]))
            for s in srcs:
                sm = ts[tm] == s
                ps, ns = int((yt[sm] == 1).sum()), int((yt[sm] == 0).sum())
                if ps >= 1 and ns >= 1:
                    m["test_sets"].append(SOURCE_NAMES.get(s, s))
                if ps >= 5 and ns >= 5:
                    m["per_source"][SOURCE_NAMES.get(s, s)] = {
                        "auc": round(float(roc_auc_score(yt[sm], tp[sm])), 4), "n_pos": ps, "n_neg": ns}
        out["tasks"][t] = rec
        mm = rec["metrics"]
        print(f"{t:22s} AUC {mm['auc']} CI {mm['auc_ci']} sens {mm['sensitivity']} spec {mm['specificity']} "
              f"pos/neg {n_pos}/{n_neg} thr {screen}/{high} raw {raw} cal {a:.2f},{b:.2f} {mm['per_source']}")
    if "test_grade_logits" in d.files:
        gl, g, src = d["test_grade_logits"], d["test_grade"], d["test_source"]
        gm = g >= 0
        res = {"qwk": round(float(cohen_kappa_score(g[gm], gl[gm].argmax(1), weights="quadratic")), 4),
               "n": int(gm.sum()), "test_sets": [], "per_source": {}}
        for s in sorted(set(src[gm])):
            sm = gm & (src == s)
            res["test_sets"].append(SOURCE_NAMES.get(s, s))
            res["per_source"][SOURCE_NAMES.get(s, s)] = {
                "qwk": round(float(cohen_kappa_score(g[sm], gl[sm].argmax(1), weights="quadratic")), 4),
                "n": int(sm.sum())}
            # referable DR (grade >= 2) AUC from the grade distribution
            pr = np.exp(gl[sm] - gl[sm].max(1, keepdims=True))
            pr = pr / pr.sum(1, keepdims=True)
            yr = (g[sm] >= 2).astype(int)
            if 0 < yr.sum() < len(yr):
                res["per_source"][SOURCE_NAMES.get(s, s)]["referable_auc"] = round(
                    float(roc_auc_score(yr, pr[:, 2:].sum(1))), 4)
        out["grade"] = res
        print("grade", json.dumps(res))
    with open(os.path.join(ckpt, f"{modality}_metrics.json"), "w") as f:
        json.dump(out, f, indent=1)


if __name__ == "__main__":
    main()
