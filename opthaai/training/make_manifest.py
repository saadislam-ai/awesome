"""Publish trained models and write web/public/models/manifest.json.

Usage: python make_manifest.py CKPT_DIR ONNX_DIR WEB_MODELS_DIR CANON_DIR VERSION

ONNX_DIR holds gate.onnx, fundus.onnx and oct.onnx from export_onnx.py. Each
file is copied to WEB_MODELS_DIR under a content-hashed name such as
fundus-1a2b3c4d.onnx, so browsers and CDNs can cache it forever and a new
deploy can never mix an old model with a new manifest. Model files in
WEB_MODELS_DIR that the new manifest does not reference are removed. The
sample list of the existing manifest is kept.

Per model, "overall" is copied unchanged from <model>_metrics.json
(evaluate.py, overall_outcomes()): how often the overall result shown at the
top of a result (the band of "abnormal", raised to Likely when any single
condition is Likely) was Low, Possible or Likely on test images without and
with a condition, pooled and per test dataset. A model without it in its
metrics file gets no "overall" field. Metrics files written before
evaluate.py added "borderline_by_condition" (per condition: how often a Low
result listed it as a borderline finding, in images without any condition
and in images with that condition) get it recomputed here from
CKPT_DIR/<model>_preds.npz with the published calibration and cut-offs; the
rest of the recomputed "overall" must equal the stored one, or nothing is
written. The checkpoint folder is only read.

By Dr. Saad Islam
"""
from __future__ import annotations

import glob
import hashlib
import json
import os
import shutil
import sys

import numpy as np
import pandas as pd

from models import FUNDUS_TASKS, OCT_TASKS, DR_GRADES, GATE_LABELS

FUNDUS_INFO = {
    "dr": ("Diabetic retinopathy", "Damage to the retinal blood vessels caused by diabetes, seen as microaneurysms, hemorrhages and exudates."),
    "glaucoma": ("Glaucoma (suspect)", "Signs of glaucomatous optic nerve damage, mainly enlarged cupping of the optic disc."),
    "amd": ("Age-related macular degeneration", "Degeneration of the macula: drusen, pigment changes, atrophy or neovascular scarring."),
    "cataract": ("Cataract / media opacity", "Clouding of the lens or other ocular media that makes the fundus view hazy."),
    "myopia": ("Pathologic myopia", "Degenerative changes from high short-sightedness: tessellation, atrophy around the disc and macula."),
    "hypertensive": ("Hypertensive retinopathy", "Retinal blood vessel changes caused by high blood pressure."),
    "rvo": ("Retinal vein occlusion", "A blocked retinal vein with hemorrhages and swelling in the affected area."),
    "disc_edema": ("Optic disc edema", "Swelling of the optic disc, for example from raised pressure around the brain (papilledema)."),
    "retinal_detachment": ("Retinal detachment", "Separation of the retina from the tissue underneath it."),
    "retinitis_pigmentosa": ("Retinitis pigmentosa", "An inherited retinal degeneration with typical dark pigment clumps."),
    "cscr": ("Central serous chorioretinopathy", "A blister of fluid under the central retina."),
    "macular_scar": ("Macular scar", "Scarring of the central retina, for example after inflammation or old neovascular disease."),
    "abnormal": ("Any abnormality", "Overall AI score for signs of any disease or abnormality in the photo."),
}
OCT_INFO = {
    "cnv": ("Choroidal neovascularization (wet AMD)", "Abnormal new blood vessels under the retina with fluid or bleeding, typical of wet AMD."),
    "drusen": ("Drusen (early / intermediate AMD)", "Deposits under the retinal pigment epithelium, the hallmark of early and intermediate AMD."),
    "dme": ("Diabetic macular edema", "Fluid in the central retina caused by diabetes."),
    "erm": ("Epiretinal membrane", "A thin fibrous layer on the retinal surface that can wrinkle the macula."),
    "rvo": ("Retinal vein occlusion (macular edema)", "Macular swelling caused by a blocked retinal vein."),
    "vid": ("Macular hole / vitreomacular traction", "Diseases of the vitreoretinal interface, such as a macular hole or vitreous traction on the macula."),
    "abnormal": ("Any abnormality", "Overall AI score for signs of any disease or abnormality in the scan."),
}

# DR grading sets: prepare_data.grade_labels() counts a grade 0 image as "no abnormality", so in these
# sets "without any condition" means only that no diabetic retinopathy was found.
DR_ONLY = dict(graded_only_for="diabetic retinopathy",
               note="Graded only for diabetic retinopathy: an image with no diabetic retinopathy counts as an image "
                    "without any condition (for the any-abnormality score and the overall result), although other "
                    "conditions were not graded.")

DATASETS = {
    "fundus": [
        dict(key="odir", name="ODIR-5K (Ocular Disease Intelligent Recognition)", license="MIT (Hugging Face mirror bumbledeep/odir); research data from Peking University and Shanggong Medical Technology",
             url="https://huggingface.co/datasets/bumbledeep/odir"),
        dict(key="rfmid", name="RFMiD (Retinal Fundus Multi-disease Image Dataset)", license="CC BY 4.0",
             url="https://riadd.grand-challenge.org/"),
        dict(key="aptos", name="APTOS 2019 Blindness Detection", license="Kaggle competition data (Hugging Face mirror bumbledeep/aptos)",
             url="https://www.kaggle.com/c/aptos2019-blindness-detection", **DR_ONLY),
        dict(key="eyepacs", name="EyePACS (Kaggle Diabetic Retinopathy Detection, subset)", license="Kaggle competition data (Hugging Face mirror bumbledeep/eyepacs)",
             url="https://www.kaggle.com/c/diabetic-retinopathy-detection", **DR_ONLY),
        dict(key="idrid", name="IDRiD (Indian Diabetic Retinopathy Image Dataset)", license="CC BY 4.0",
             url="https://idrid.grand-challenge.org/", **DR_ONLY),
        dict(key="airogs", name="Glaucoma collection: training images pooled from EyePACS-Glaucoma, ODIR, G1020, ORIGA, BEH, PAPILA, HRF, REFUGE, FIVES and others; validation and test images from EyePACS-AIROGS-light",
             license="CC BY 4.0 as published on the Hugging Face mirror Nj-1111/Glaucoma_Dataset (component datasets carry their own terms)",
             url="https://huggingface.co/datasets/Nj-1111/Glaucoma_Dataset"),
        dict(key="peacein", name="Multi-class color fundus collection (INFINITY project, gathered from public sources)", license="Not stated by the publisher",
             url="https://huggingface.co/datasets/Peacein/color-fundus-eye"),
        dict(key="messidor2", name="Messidor-2", license="Messidor-2 research license (ADCIS); used only for external testing",
             url="https://www.adcis.net/en/third-party/messidor2/", **DR_ONLY),
    ],
    "oct": [
        dict(key="kermany", name="Kermany et al. 2018, labeled OCT images (v3)", license="CC BY 4.0",
             url="https://data.mendeley.com/datasets/rscbjbr9sj/3",
             note="Training and validation split by patient; the official test set's patients do not occur in training."),
        dict(key="octdl", name="OCTDL: Optical Coherence Tomography Dataset for Deep Learning", license="CC BY 4.0",
             url="https://doi.org/10.1038/s41597-024-03182-7",
             note="Split per image because the public copy has no patient IDs: scans of one patient can appear in both training and test, so OCTDL results may be somewhat optimistic."),
    ],
}

PRETRAINED = [
    dict(name="ClementP/FundusDRGrading-efficientnet_b0 (fundus backbone initialization)", license="MIT",
         url="https://huggingface.co/ClementP/FundusDRGrading-efficientnet_b0"),
    dict(name="timm EfficientNet-B0 and MobileNetV3-Small ImageNet weights", license="Apache 2.0",
         url="https://huggingface.co/timm"),
]


MIN_SOURCE_POS = 20        # per-source checks need at least this many positive test images
MIN_SOURCE_SENS = 0.80     # sensitivity at the Possible cut-off on any such source
MIN_SOURCE_AUC_LB = 0.75   # lower bound of the AUC 95 percent CI on any such source
MIN_SOURCE_SPEC = 0.60     # specificity at the Possible cut-off on any source with 20+ negatives
MIN_VAL_SENS = 0.85        # validation sensitivity at the final Possible cut-off


def experimental_flag(key: str, m: dict, n_train_pos: int, n_sources: int) -> tuple[bool, str]:
    reasons = []
    if n_train_pos < 200:
        reasons.append(f"only {n_train_pos} positive training images")
    if n_sources < 2 and key != "abnormal":
        reasons.append("trained on a single data source")
    met = m["metrics"]
    if met["auc"] is None:
        reasons.append("not enough test images to measure accuracy")
    elif met["n_pos"] < 30:
        reasons.append(f"only {met['n_pos']} positive test images")
    elif met["auc_ci"] and met["auc_ci"][0] < 0.8:
        reasons.append("lower validated accuracy")
    ops = (m.get("val") or {}).get("operating_points") or {}
    if ops.get("sensitivity") is not None and ops["sensitivity"] < MIN_VAL_SENS:
        reasons.append(f"finds fewer cases at the Possible cut-off (validation sensitivity {round(100 * ops['sensitivity'])} percent)")
    for src, e in met.get("per_source", {}).items():
        if not e.get("informative"):
            continue
        # DR: judge sensitivity on moderate or worse DR (needs referral) when
        # the dataset has grades; mild DR is reported separately.
        sens = e.get("sensitivity_referable", e.get("sensitivity"))
        n_sens = e.get("n_referable", e.get("n_pos", 0))
        if sens is not None and n_sens >= MIN_SOURCE_POS and sens < MIN_SOURCE_SENS:
            what = "moderate or worse DR" if "sensitivity_referable" in e else "cases"
            reasons.append(f"misses more {what} on {src} images (sensitivity {round(100 * sens)} percent)")
        if e.get("n_neg", 0) >= MIN_SOURCE_POS and e.get("specificity") is not None and e["specificity"] < MIN_SOURCE_SPEC:
            reasons.append(f"more false alarms on {src} images (specificity {round(100 * e['specificity'])} percent)")
        if e.get("n_pos", 0) >= MIN_SOURCE_POS and e.get("auc_ci") and e["auc_ci"][0] < MIN_SOURCE_AUC_LB:
            reasons.append(f"lower accuracy on {src} images")
    return (len(reasons) > 0, "; ".join(reasons))


def overall_with_borderline(ckpt: str, mod: str, tasks: list[str], met: dict) -> dict | None:
    """The metrics file's "overall", with "borderline_by_condition" added from the test predictions when
    it is missing (metrics written by an older evaluate.py). Exits when the recomputed numbers differ
    from the stored ones, so the manifest never mixes two evaluations."""
    ov = met.get("overall")
    if ov is None or "borderline_by_condition" in ov:
        return ov
    preds = os.path.join(ckpt, f"{mod}_preds.npz")
    if not os.path.isfile(preds):
        sys.exit(f"{mod}: overall has no borderline_by_condition and {preds} is missing; run evaluate.py again")
    from evaluate import overall_outcomes
    d = np.load(preds, allow_pickle=True)
    fresh = overall_outcomes(d["test_logits"], d["test_labels"], d["test_source"].astype(str), tasks, met["tasks"])
    if {k: v for k, v in fresh.items() if k != "borderline_by_condition"} != ov:
        sys.exit(f"{mod}: overall recomputed from {preds} differs from {mod}_metrics.json; run evaluate.py again")
    return fresh


def sha8(path: str) -> str:
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()[:8]


def main():
    if len(sys.argv) != 6:
        sys.exit(__doc__)
    ckpt, onnx_dir, models_dir, canon, version = sys.argv[1:6]
    if os.path.realpath(onnx_dir) == os.path.realpath(models_dir):
        sys.exit("ONNX_DIR and WEB_MODELS_DIR must be different folders (old model files are removed from the latter)")
    # 1. Load and check every input before touching the web folder.
    src = {k: os.path.join(onnx_dir, f"{k}.onnx") for k in ("gate", "fundus", "oct")}
    for k, pth in src.items():
        if not os.path.isfile(pth):
            sys.exit(f"missing {pth}")
    gm = json.load(open(os.path.join(ckpt, "gate_metrics.json")))
    mets = {m: json.load(open(os.path.join(ckpt, f"{m}_metrics.json"))) for m in ("fundus", "oct")}
    idxs = {m: pd.read_csv(os.path.join(canon, f"index_{m}.csv"), dtype={"id": str}, low_memory=False)
            for m in ("fundus", "oct")}
    old_path = os.path.join(models_dir, "manifest.json")
    old = json.load(open(old_path)) if os.path.exists(old_path) else {}
    files = {k: (f"{k}-{sha8(p)}.onnx", os.path.getsize(p)) for k, p in src.items()}

    man = {"schema": 1, "version": version, "stub": False, "author": "By Dr. Saad Islam",
           "normalization": {"mean": [0.485, 0.456, 0.406], "std": [0.229, 0.224, 0.225]}}
    man["gate"] = {"file": files["gate"][0], "bytes": files["gate"][1],
                   "size": 224, "pipeline": "gate", "input": "input", "output": "logits",
                   "labels": GATE_LABELS, "min_confidence": 0.6,
                   "metrics": {"accuracy": gm["accuracy"], "balanced_accuracy": gm["balanced_accuracy"],
                               "n_test": gm["n_test"]}}
    man["models"] = {}
    for mod, tasks, info, size, cam in (("fundus", FUNDUS_TASKS, FUNDUS_INFO, 384, 12),
                                         ("oct", OCT_TASKS, OCT_INFO, 256, 8)):
        met, idx = mets[mod], idxs[mod]
        pre = "f_" if mod == "fundus" else "o_"
        tr = idx[idx.split == "train"]
        out_tasks = []
        for t in tasks:
            m = met["tasks"][t]
            col = pre + t
            n_pos = int((tr[col] == 1).sum())
            n_src = int(tr[tr[col] == 1].source.nunique())
            exp, why = experimental_flag(t, m, n_pos, n_src)
            out_tasks.append({
                "key": t, "name": info[t][0], "description": info[t][1],
                "experimental": exp, "experimental_reason": why,
                "calibration": m["calibration"], "thresholds": m["thresholds"],
                "validation": m.get("val"),
                "metrics": {**m["metrics"], "n_train_pos": n_pos},
            })
        entry = {"file": files[mod][0], "bytes": files[mod][1],
                 "size": size, "pipeline": mod, "input": "input",
                 "outputs": {"logits": "logits", "cam": "cam", **({"grade": "grade_logits"} if mod == "fundus" else {})},
                 "cam_size": cam, "tasks": out_tasks}
        if mod == "fundus":
            entry["grade"] = {"labels": DR_GRADES, "metrics": met.get("grade", {"qwk": None, "test_sets": []})}
        # How often the overall result (the band of "abnormal", raised to Likely when any
        # condition is Likely) was Low, Possible or Likely on test images without and with a
        # condition (evaluate.py, overall_outcomes()). Copied unchanged (borderline_by_condition
        # recomputed only when an older metrics file lacks it); absent stays absent.
        overall = overall_with_borderline(ckpt, mod, tasks, met)
        if overall is not None:
            entry["overall"] = overall
        ds = []
        for d in DATASETS[mod]:
            sub = idx[idx.source == d["key"]]
            ds.append({**{k: v for k, v in d.items() if k != "key"},
                       "images": {s: int((sub.split == s).sum()) for s in ("train", "val", "test")}})
        entry["datasets"] = ds
        man["models"][mod] = entry
    man["pretrained"] = PRETRAINED
    man["samples"] = old.get("samples", [])

    # 2. Publish: copy hashed model files, write the manifest atomically, then
    #    remove model files the new manifest no longer references.
    for k, (name, _) in files.items():
        shutil.copyfile(src[k], os.path.join(models_dir, name))
    tmp = old_path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(man, f, indent=1)
    os.replace(tmp, old_path)
    keep = {v[0] for v in files.values()}
    for pth in glob.glob(os.path.join(models_dir, "*.onnx")):
        if os.path.basename(pth) not in keep:
            os.remove(pth)
            print("removed", os.path.basename(pth))
    print("wrote manifest", version, sorted(keep))


if __name__ == "__main__":
    main()
