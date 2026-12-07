"""Calibrate, choose risk thresholds on validation data and measure test performance.

* Which images count. For each task only "informative" sources, those with
  both positive and negative labels for that task in the split, are used for
  calibration, thresholds and the headline test metrics. A source with one
  class only (for example a glaucoma set whose other images are "unknown"
  for a given disease) would otherwise reward the model for telling datasets
  apart. One-class sources are still reported per source (sensitivity or
  specificity only).
* Calibration: per-task Platt scaling p = sigmoid(a*z + b) fitted on the
  validation logits; identity (a=1, b=0) when there are fewer than 10
  validation positives or negatives or the fit is degenerate.
* Thresholds on calibrated p, validation data (see thresholds()):
    sens90 = 90 percent sensitivity point, spec95 = 95 percent specificity point
    screen = min(sens90, spec95), at most 0.5; raised to 0.05 only when the
             validation sensitivity stays at or above 90 percent there; then
             raised to the 80 percent specificity point if fewer than 80
             percent of validation images without the condition stay Low
             (a weak model must not flag most healthy eyes)
    high   = max(sens90, spec95), clamped to [0.5, 0.9], never below screen
  so that a band never contradicts the percentage shown next to it.
* Test metrics (informative sources): ROC AUC with a stratified bootstrap 95
  percent CI, sensitivity and specificity at both thresholds with Wilson 95
  percent CIs, calibration on the test images (Brier score, calibration in
  the large, calibration slope), the share of images with the condition in
  each band; the same per source; DR grade quadratic weighted kappa and
  referable DR AUC per source.

Usage: python evaluate.py fundus|oct CKPT_DIR

By Dr. Saad Islam
"""
from __future__ import annotations

import json
import math
import os
import sys

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import cohen_kappa_score, roc_auc_score

from models import FUNDUS_TASKS, OCT_TASKS

SOURCE_NAMES = {
    "odir": "ODIR-5K", "aptos": "APTOS 2019", "eyepacs": "EyePACS", "idrid": "IDRiD",
    "messidor2": "Messidor-2", "airogs": "EyePACS-AIROGS-light", "peacein": "Fundus multi-source (INFINITY)",
    "rfmid": "RFMiD", "kermany": "Kermany 2018 OCT", "octdl": "OCTDL",
}

SCREEN_MAX = 0.5        # 50 percent or more is never Low
SCREEN_FLOOR = 0.05     # preferred lowest Possible cut-off, used only if sensitivity allows
MIN_SCREEN_SPEC = 0.80  # at least this share of validation negatives must stay Low
HIGH_RANGE = (0.5, 0.9)  # Likely means at least 50 percent; 90 percent or more is always Likely
MIN_CAL = 10            # validation positives and negatives needed for Platt scaling


def sigmoid(x):
    return 1.0 / (1.0 + np.exp(-x))


def r4(x):
    return None if x is None else round(float(x), 4)


def floor4(x: float) -> float:
    return math.floor(round(x * 1e4, 6)) / 1e4


def ceil4(x: float) -> float:
    return math.ceil(round(x * 1e4, 6)) / 1e4


def platt(z, y):
    if (y == 1).sum() < MIN_CAL or (y == 0).sum() < MIN_CAL:
        return 1.0, 0.0
    lr = LogisticRegression(C=100.0, max_iter=1000)
    lr.fit(z.reshape(-1, 1), y)
    a, b = float(lr.coef_[0, 0]), float(lr.intercept_[0])
    if a <= 0.05:  # degenerate fit: keep the raw sigmoid
        return 1.0, 0.0
    return a, b


def thresholds(p, y):
    """Screen and high thresholds on calibrated validation probabilities.

    Returns (screen, high, info). info holds the raw operating points and the
    validation sensitivity and specificity at the final thresholds (None when
    there are fewer than 5 validation positives or negatives; then the
    defaults 0.3 and 0.7 are used).
    """
    pos, neg = np.sort(p[y == 1]), np.sort(p[y == 0])
    if len(pos) < 5 or len(neg) < 5:
        return 0.3, 0.7, None
    # sensitivity >= 0.9  <=> at most 10% of positives below threshold
    sens90 = float(pos[int(np.floor(0.10 * len(pos)))])
    # specificity >= 0.95 <=> at least 95% of negatives below threshold
    k = min(len(neg) - 1, int(np.ceil(0.95 * len(neg))))
    spec95 = float(np.nextafter(neg[k - 1], 1.0)) if k >= 1 else float(neg[0])
    k80 = min(len(neg) - 1, int(np.ceil(MIN_SCREEN_SPEC * len(neg))))
    spec80 = float(np.nextafter(neg[k80 - 1], 1.0)) if k80 >= 1 else float(neg[0])
    screen = min(sens90, spec95, SCREEN_MAX)
    floored = spec_floor = False
    if screen < SCREEN_FLOOR and float((pos >= SCREEN_FLOOR).mean()) >= 0.90:
        screen, floored = SCREEN_FLOOR, True
    if float((neg < screen).mean()) < MIN_SCREEN_SPEC:
        screen, spec_floor = min(spec80, SCREEN_MAX), True
    high = min(max(max(sens90, spec95), HIGH_RANGE[0]), HIGH_RANGE[1])
    # Round in the safe direction: screen down (keeps sensitivity), high up
    # (keeps specificity).
    screen = floor4(screen)
    high = ceil4(max(high, screen))
    info = {
        "sens90": r4(sens90), "spec95": r4(spec95), "spec80": r4(spec80),
        "screen_floor_applied": floored, "specificity_floor_applied": spec_floor,
        "sensitivity": r4((pos >= screen).mean()), "specificity": r4((neg < screen).mean()),
        "sensitivity_high": r4((pos >= high).mean()), "specificity_high": r4((neg < high).mean()),
    }
    return screen, high, info


def boot_auc(y, s, n=1000, seed=0):
    rng = np.random.default_rng(seed)
    pi, ni = np.nonzero(y == 1)[0], np.nonzero(y == 0)[0]
    vals = []
    for _ in range(n):
        idx = np.concatenate([rng.choice(pi, len(pi)), rng.choice(ni, len(ni))])
        vals.append(roc_auc_score(y[idx], s[idx]))
    return [r4(np.percentile(vals, 2.5)), r4(np.percentile(vals, 97.5))]


def wilson(k: int, n: int, z: float = 1.96):
    if n == 0:
        return None
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [r4(max(0.0, c - h)), r4(min(1.0, c + h))]


def calibration_stats(p, y):
    """Brier score, calibration in the large (intercept with slope fixed at 1)
    and calibration slope, from a logistic fit of y on logit(p). A perfectly
    calibrated model has intercept 0 and slope 1; a negative intercept means
    the percentages are too high on these images."""
    p = np.clip(p.astype(np.float64), 1e-6, 1 - 1e-6)
    lp = np.log(p / (1 - p))
    out = {"brier": r4(np.mean((p - y) ** 2)), "intercept": None, "slope": None}
    if (y == 1).sum() < 5 or (y == 0).sum() < 5:
        return out
    b = 0.0
    for _ in range(50):  # Newton steps for the offset-only model
        q = sigmoid(lp + b)
        g, h = float(np.sum(y - q)), float(np.sum(q * (1 - q)))
        if h < 1e-12:
            break
        b += g / h
        if abs(g / h) < 1e-8:
            break
    lr = LogisticRegression(C=1e6, max_iter=1000).fit(lp.reshape(-1, 1), y)
    out["intercept"], out["slope"] = r4(b), r4(lr.coef_[0, 0])
    return out


def rates(p, y, screen, high):
    pos, neg = p[y == 1], p[y == 0]
    m = {"n_pos": int(len(pos)), "n_neg": int(len(neg))}
    if len(pos):
        k = int((pos >= screen).sum())
        m.update(sensitivity=r4(k / len(pos)), sensitivity_ci=wilson(k, len(pos)),
                 sensitivity_high=r4((pos >= high).mean()))
    if len(neg):
        k = int((neg < screen).sum())
        m.update(specificity=r4(k / len(neg)), specificity_ci=wilson(k, len(neg)),
                 specificity_high=r4((neg < high).mean()))
    return m


def bands(p, y, screen, high):
    """Number of test images and of images with the condition in each band."""
    res = {}
    for name, m in (("low", p < screen), ("possible", (p >= screen) & (p < high)), ("likely", p >= high)):
        res[name] = {"n": int(m.sum()), "n_pos": int((y[m] == 1).sum())}
    return res


def informative(src, y):
    """Sources that have at least one positive and one negative label."""
    return sorted(s for s in set(src) if (y[src == s] == 1).any() and (y[src == s] == 0).any())


def evaluate_task(vz, vy, vs, tz, ty, ts, grade=None):
    # --- calibration and thresholds on validation data
    known = vy >= 0
    inf_v = informative(vs[known], vy[known])
    use = known & np.isin(vs, inf_v)
    if (vy[use] == 1).sum() < MIN_CAL or (vy[use] == 0).sum() < MIN_CAL:
        use, cal_sources = known, "all"
    else:
        cal_sources = "informative"
    a, b = platt(vz[use], vy[use])
    vp = sigmoid(a * vz[use] + b)
    screen, high, info = thresholds(vp, vy[use])
    n_vp, n_vn = int((vy[use] == 1).sum()), int((vy[use] == 0).sum())
    rec = {
        "calibration": {"a": r4(a) if a != 1.0 else 1.0, "b": r4(b) if b != 0.0 else 0.0},
        "thresholds": {"screen": screen, "high": high},
        "val": {"n_pos": n_vp, "n_neg": n_vn, "prevalence": r4(n_vp / max(1, n_vp + n_vn)),
                "sources": [SOURCE_NAMES.get(s, s) for s in sorted(set(vs[use]))],
                "calibration_sources": cal_sources, "operating_points": info},
    }
    # --- test data
    known = ty >= 0
    tp_all = sigmoid(a * tz + b)
    inf_t = informative(ts[known], ty[known])
    head = known & np.isin(ts, inf_t)
    y, p = ty[head], tp_all[head]
    m = {"auc": None, "auc_ci": None, "sensitivity": None, "specificity": None,
         "sensitivity_high": None, "specificity_high": None, "n_pos": int((y == 1).sum()),
         "n_neg": int((y == 0).sum()), "test_sets": [SOURCE_NAMES.get(s, s) for s in inf_t],
         "other_test_sets": [SOURCE_NAMES.get(s, s) for s in sorted(set(ts[known]) - set(inf_t))],
         "per_source": {}}
    if m["n_pos"] >= 5 and m["n_neg"] >= 5:
        m["auc"] = r4(roc_auc_score(y, p))
        m["auc_ci"] = boot_auc(y, p)
        m.update(rates(p, y, screen, high))
        m["test_calibration"] = calibration_stats(p, y)
        m["bands"] = bands(p, y, screen, high)
    for s in sorted(set(ts[known])):
        sm = known & (ts == s)
        ys, ps = ty[sm], tp_all[sm]
        e = rates(ps, ys, screen, high)
        if grade is not None and (grade[sm] >= 0).any():
            # DR-graded datasets (dr and abnormal tasks): sensitivity by severity, since mild DR (grade 1) rarely
            # needs referral while moderate or worse (grade >= 2) does.
            gs = grade[sm]
            for name, gm in (("sensitivity_mild", gs == 1), ("sensitivity_referable", gs >= 2)):
                if gm.sum() >= 5:
                    k = int((ps[gm] >= screen).sum())
                    e[name], e[name + "_ci"], e["n_" + name[12:]] = r4(k / gm.sum()), wilson(k, int(gm.sum())), int(gm.sum())
        e["informative"] = s in inf_t
        if e["n_pos"] >= 5 and e["n_neg"] >= 5:
            e["auc"] = r4(roc_auc_score(ys, ps))
            e["auc_ci"] = boot_auc(ys, ps, n=500)
            e["test_calibration"] = calibration_stats(ps, ys)
        m["per_source"][SOURCE_NAMES.get(s, s)] = e
    rec["metrics"] = m
    return rec


BAND_NAMES = ("low", "possible", "likely")


def task_bands(z, tasks, recs):
    """Band per image and task (0 Low, 1 Possible, 2 Likely), with the published calibration and cut-offs."""
    out = np.zeros(z.shape, dtype=int)
    for j, t in enumerate(tasks):
        c, th = recs[t]["calibration"], recs[t]["thresholds"]
        p = sigmoid(c["a"] * z[:, j] + c["b"])
        out[:, j] = (p >= th["screen"]).astype(int) + (p >= th["high"]).astype(int)
    return out


def overall_band(b, tasks):
    """Overall result as on the result screen (web/src/lib/results.ts), from task bands b [N, T].

    It is the band of the "any abnormality" score, raised to Likely when any single condition is Likely.
    A condition in the Possible band is listed as a borderline finding but does not raise the overall
    result: every condition's Possible cut-off is tuned for sensitivity, so with a dozen conditions most
    healthy eyes would otherwise come out Possible, and an overall Possible would then be more common in
    healthy eyes than in eyes with disease. Returns (overall band, has a borderline finding)."""
    ai = tasks.index("abnormal")
    cond = [j for j, t in enumerate(tasks) if t != "abnormal"]
    return np.where((b[:, cond] == 2).any(1), 2, b[:, ai]), (b[:, cond] == 1).any(1)


def overall_outcomes(tz, ty, ts, tasks, recs):
    """How often test images without and with a condition (the abnormal label) get each overall result.

    Pooled over the datasets that have both (as the headline metrics), plus each dataset on its own.
    "low_with_borderline" counts overall Low results that list at least one Possible condition.

    "borderline_by_condition" gives, per condition and pooled over the same datasets, how often an
    overall Low result listed that condition as a borderline finding: in images without any condition
    (abnormal label 0) and in images with that condition (its own label 1). The pooled count above is
    dominated by a few conditions (cataract, glaucoma); for others (optic disc edema, for one) a Low
    result with that borderline finding is far more common in eyes that have the condition, so the
    website quotes these numbers for the condition it names, never the pooled one."""
    ai = tasks.index("abnormal")
    y = ty[:, ai]
    known = y >= 0
    inf = informative(ts[known], y[known])
    b = task_bands(tz, tasks, recs)
    ov, border = overall_band(b, tasks)
    pool = known & np.isin(ts, inf)

    def counts(mask):
        res = {}
        for name, lab in (("no_condition", 0), ("condition", 1)):
            m = mask & (y == lab)
            e = {"n": int(m.sum())}
            for k, band in enumerate(BAND_NAMES):
                e[band] = int((ov[m] == k).sum())
            e["low_with_borderline"] = int((m & (ov == 0) & border).sum())
            res[name] = e
        return res

    by_cond = {}
    for j, t in enumerate(tasks):
        if j == ai:
            continue
        low_t = (ov == 0) & (b[:, j] == 1)
        by_cond[t] = {name: {"n": int(m.sum()), "low_with_borderline": int((m & low_t).sum())}
                      for name, m in (("no_condition", pool & (y == 0)), ("condition", pool & (ty[:, j] == 1)))}
    out = {"rule": "abnormal band, raised to likely when any condition is likely",
           "test_sets": [SOURCE_NAMES.get(s, s) for s in inf], **counts(pool),
           "borderline_by_condition": by_cond,
           "per_source": {SOURCE_NAMES.get(s, s): counts(known & (ts == s)) for s in inf}}
    return out


def evaluate_grade(gl, g, src):
    gm = g >= 0
    res = {"qwk": r4(cohen_kappa_score(g[gm], gl[gm].argmax(1), weights="quadratic")),
           "n": int(gm.sum()), "test_sets": [], "per_source": {}}
    for s in sorted(set(src[gm])):
        sm = gm & (src == s)
        name = SOURCE_NAMES.get(s, s)
        res["test_sets"].append(name)
        e = {"qwk": r4(cohen_kappa_score(g[sm], gl[sm].argmax(1), weights="quadratic")), "n": int(sm.sum())}
        # referable DR (grade >= 2) AUC from the grade distribution
        pr = np.exp(gl[sm] - gl[sm].max(1, keepdims=True))
        pr = pr / pr.sum(1, keepdims=True)
        yr = (g[sm] >= 2).astype(int)
        if 5 <= yr.sum() <= len(yr) - 5:
            e["referable_auc"] = r4(roc_auc_score(yr, pr[:, 2:].sum(1)))
            e["referable_auc_ci"] = boot_auc(yr, pr[:, 2:].sum(1), n=500)
        res["per_source"][name] = e
    return res


def main():
    modality, ckpt = sys.argv[1], sys.argv[2]
    tasks = FUNDUS_TASKS if modality == "fundus" else OCT_TASKS
    d = np.load(os.path.join(ckpt, f"{modality}_preds.npz"), allow_pickle=True)
    vz, vy, vs = d["val_logits"], d["val_labels"], d["val_source"].astype(str)
    tz, ty, ts = d["test_logits"], d["test_labels"], d["test_source"].astype(str)
    out = {"tasks": {}}
    for j, t in enumerate(tasks):
        grade = d["test_grade"] if (t in ("dr", "abnormal") and "test_grade" in d.files) else None
        rec = evaluate_task(vz[:, j], vy[:, j], vs, tz[:, j], ty[:, j], ts, grade)
        out["tasks"][t] = rec
        mm, th = rec["metrics"], rec["thresholds"]
        ps = {k: (v.get("auc"), v.get("sensitivity"), v.get("specificity")) for k, v in mm["per_source"].items()}
        print(f"{t:21s} AUC {mm['auc']} CI {mm['auc_ci']} sens {mm['sensitivity']} spec {mm['specificity']} "
              f"pos/neg {mm['n_pos']}/{mm['n_neg']} thr {th['screen']}/{th['high']} "
              f"cal {rec['calibration']} testcal {mm.get('test_calibration')} val {rec['val']['operating_points']} "
              f"per-source(auc,sens,spec) {ps}", flush=True)
    if "abnormal" in tasks:
        out["overall"] = overall_outcomes(tz, ty, ts, tasks, out["tasks"])
        print("overall", json.dumps({k: v for k, v in out["overall"].items() if k != "per_source"}), flush=True)
    if "test_grade_logits" in d.files:
        out["grade"] = evaluate_grade(d["test_grade_logits"], d["test_grade"], ts)
        print("grade", json.dumps(out["grade"]))
    with open(os.path.join(ckpt, f"{modality}_metrics.json"), "w") as f:
        json.dump(out, f, indent=1)


if __name__ == "__main__":
    main()
