"""Harmonise public datasets into canonical model inputs + one metadata table.

For every image this script applies the exact canonical preprocessing from
preprocess.py (fundus 384, OCT 256, gate 224 for a subset), stores the
result as a high quality JPEG and records harmonised multi-label targets
(1 positive, 0 negative, -1 unknown / masked in the loss), the DR grade where
available, the split and a perceptual hash for de-duplication.

Usage: python prepare_data.py RAW_DIR OUT_DIR [source ...]

By Dr. Saad Islam
"""
from __future__ import annotations

import csv
import glob
import hashlib
import io
import json
import os
import re
import sys
import zipfile
from itertools import islice
from multiprocessing import Pool

import numpy as np
import pyarrow.parquet as pq
from PIL import Image

import preprocess as P
from models import FUNDUS_TASKS, OCT_TASKS

Image.MAX_IMAGE_PIXELS = None


def h01(s: str) -> float:
    """Deterministic pseudo-random number in [0, 1) from a string."""
    return int(hashlib.sha1(s.encode()).hexdigest()[:8], 16) / 2 ** 32


def split3(key: str, test=0.2, val=0.1) -> str:
    r = h01(key)
    return "test" if r < test else ("val" if r < test + val else "train")


def dhash(canvas: np.ndarray) -> str:
    g = canvas.mean(axis=2) if canvas.ndim == 3 else canvas
    small = P.area_resize(g, 9, 8)
    bits = (small[:, 1:] > small[:, :-1]).reshape(-1)
    return "%016x" % int("".join("1" if b else "0" for b in bits), 2)


# ---------------------------------------------------------------- labels
def flab(**kw) -> dict:
    d = {t: -1 for t in FUNDUS_TASKS}
    d.update(kw)
    return d


def olab(**kw) -> dict:
    d = {t: -1 for t in OCT_TASKS}
    d.update(kw)
    return d


ODIR_TASKS = ["dr", "glaucoma", "amd", "cataract", "myopia", "hypertensive"]
ODIR_MAP = {"diabetes": "dr", "glaucoma": "glaucoma", "age_related_macular_degeneration": "amd",
            "cataract": "cataract", "pathological_myopia": "myopia", "hypertension": "hypertensive"}
PEACEIN_TASKS = ["dr", "glaucoma", "myopia", "disc_edema", "retinal_detachment",
                 "retinitis_pigmentosa", "cscr", "macular_scar"]
PEACEIN_MAP = {"Central Serous Chorioretinopathy [Color Fundus]": "cscr", "Diabetic Retinopathy": "dr",
               "Disc Edema": "disc_edema", "Glaucoma": "glaucoma", "Macular Scar": "macular_scar",
               "Myopia": "myopia", "Retinal Detachment": "retinal_detachment",
               "Retinitis Pigmentosa": "retinitis_pigmentosa"}


def odir_labels(label: str) -> dict:
    if label == "normal":
        return flab(**{t: 0 for t in FUNDUS_TASKS})
    d = flab(**{t: 0 for t in ODIR_TASKS}, abnormal=1)
    if label in ODIR_MAP:
        d[ODIR_MAP[label]] = 1
    return d


def grade_labels(g: int) -> dict:
    # DR grading sets come from screening programmes. A grade 0 image is
    # counted as "no abnormality": a few may show another, ungraded disease,
    # but leaving them unknown would let the "abnormal" head learn that these
    # cameras mean disease (their only known abnormal labels would be positive).
    return flab(dr=int(g >= 1), abnormal=int(g >= 1))


def peacein_labels(cls: str) -> dict:
    if cls == "Healthy":
        return flab(**{t: 0 for t in FUNDUS_TASKS})
    d = flab(**{t: 0 for t in PEACEIN_TASKS}, abnormal=1)
    d[PEACEIN_MAP[cls]] = 1
    return d


RFMID_CODES = ["DR", "ARMD", "MH", "DN", "MYA", "BRVO", "TSLN", "ERM", "LS", "MS", "CSR", "ODC", "CRVO",
               "TV", "AH", "ODP", "ODE", "ST", "AION", "PT", "RT", "RS", "CRS", "EDN", "RPEC", "MHL", "RP",
               "CWS", "CB", "ODPM", "PRH", "MNF", "HR", "CRAO", "TD", "CME", "PTCR", "CF", "VH", "MCA", "VS",
               "BRAO", "PLQ", "HPED", "CL"]


def rfmid_labels(codes: set[str], risk: int) -> dict:
    d = {t: 0 for t in FUNDUS_TASKS}
    d["hypertensive"] = -1
    d["dr"] = int("DR" in codes)
    d["glaucoma"] = int("ODC" in codes)
    d["amd"] = int("ARMD" in codes)
    d["cataract"] = int("MH" in codes)
    d["myopia"] = int("MYA" in codes)
    d["rvo"] = int("BRVO" in codes or "CRVO" in codes)
    d["disc_edema"] = int("ODE" in codes)
    d["retinitis_pigmentosa"] = int("RP" in codes)
    d["cscr"] = int("CSR" in codes)
    d["macular_scar"] = int("MS" in codes)
    d["abnormal"] = int(risk)
    return d


KERMANY = ["CNV", "DME", "DRUSEN", "NORMAL"]


def kermany_labels(c: str) -> dict:
    if c == "NORMAL":
        return olab(**{t: 0 for t in OCT_TASKS})
    if c == "CNV":
        return olab(cnv=1, dme=0, abnormal=1)
    if c == "DME":
        return olab(dme=1, cnv=0, drusen=0, abnormal=1)
    return olab(drusen=1, cnv=0, dme=0, abnormal=1)


def octdl_labels(disease: str, sub: str, cond: str) -> dict:
    z = {t: 0 for t in OCT_TASKS}
    if disease == "NO":
        return z
    z["abnormal"] = 1
    if disease == "AMD":
        if cond == "MNV":
            z["cnv"], z["drusen"] = 1, -1
        elif cond == "MNV_suspected":
            z["cnv"], z["drusen"] = -1, 1
        else:
            z["drusen"] = 1
    elif disease == "DME":
        z["dme"] = 1
    elif disease == "ERM":
        z["erm"] = 1
    elif disease == "RVO":
        z["rvo"] = 1
    elif disease == "VID":
        z["vid"] = 1
    return z  # RAO: abnormal only


# ---------------------------------------------------------------- workers
OUT = None
GATE_FRACTION = {}


def init(out):
    global OUT
    OUT = out


def process(item):
    """item: dict(modality, source, id, data(bytes) or path, split, patient, labels, grade, gate)"""
    try:
        src = item.pop("data", None) or item.pop("path")
        im = Image.open(io.BytesIO(src) if isinstance(src, (bytes, bytearray)) else src)
        rgb = P.load_rgb(im)
        h, w = rgb.shape[:2]
        mod = item["modality"]
        rel = f"{mod}/{item['source']}/{item['id']}.jpg"
        path = os.path.join(OUT, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        if mod == "fundus":
            c = P.fundus_canvas(rgb)
            Image.fromarray(P.to_uint8(c)).save(path, quality=95, subsampling=0)
            item["dhash"] = dhash(c)
        elif mod == "oct":
            c = P.oct_canvas(rgb)
            Image.fromarray(P.to_uint8(c[:, :, 0])).save(path, quality=95)
            item["dhash"] = dhash(c)
        else:
            rel = ""
            item["dhash"] = ""
        item["path"] = rel
        if item.get("gate"):
            grel = f"gate/{item['source']}/{item['id']}.jpg"
            gp = os.path.join(OUT, grel)
            os.makedirs(os.path.dirname(gp), exist_ok=True)
            Image.fromarray(P.to_uint8(P.gate_canvas(rgb))).save(gp, quality=95, subsampling=0)
            item["gate_path"] = grel
        item["orig_w"], item["orig_h"] = w, h
        return item
    except Exception as e:  # corrupt image etc.
        return {"error": f"{item.get('source')}/{item.get('id')}: {e}"}


# ---------------------------------------------------------------- sources
def parquet_rows(pattern, columns):
    for f in sorted(glob.glob(pattern)):
        pf = pq.ParquetFile(f)
        for b in pf.iter_batches(batch_size=64, columns=columns):
            cols = {c: b.column(c).to_pylist() for c in columns}
            for i in range(b.num_rows):
                yield {c: cols[c][i] for c in columns}


def gate_pick(source, idx, frac):
    return h01(f"gate:{source}:{idx}") < frac


def src_odir(raw):
    for i, r in enumerate(parquet_rows(f"{raw}/odir.parquet", ["patient_id", "label", "image"])):
        pid = f"odir{r['patient_id']}"
        yield dict(modality="fundus", source="odir", id=f"{i:05d}", data=r["image"]["bytes"],
                   split=split3(pid), patient=pid, labels=odir_labels(r["label"]), grade=-1,
                   gate=gate_pick("odir", i, 0.12))


def src_aptos(raw):
    for i, r in enumerate(parquet_rows(f"{raw}/aptos/data/*.parquet", ["label_code", "image"])):
        g = int(r["label_code"])
        yield dict(modality="fundus", source="aptos", id=f"{i:05d}", data=r["image"]["bytes"],
                   split=split3(f"aptos{i}"), patient=f"aptos{i}", labels=grade_labels(g), grade=g,
                   gate=gate_pick("aptos", i, 0.15))


def src_eyepacs(raw):
    for i, r in enumerate(parquet_rows(f"{raw}/eyepacs/data/*.parquet", ["label_code", "image"])):
        g = int(r["label_code"])
        yield dict(modality="fundus", source="eyepacs", id=f"{i:05d}", data=r["image"]["bytes"],
                   split="val" if h01(f"eyepacs{i}") < 0.1 else "train", patient=f"eyepacs{i}",
                   labels=grade_labels(g), grade=g, gate=gate_pick("eyepacs", i, 0.06))


def src_idrid(raw):
    for split, pat in (("train", "train"), ("test", "test")):
        for i, r in enumerate(parquet_rows(f"{raw}/idrid/data/{pat}-*.parquet", ["label", "image"])):
            g = int(r["label"])
            s = split if split == "test" else ("val" if h01(f"idrid{i}") < 0.15 else "train")
            yield dict(modality="fundus", source="idrid", id=f"{pat}{i:04d}", data=r["image"]["bytes"],
                       split=s, patient=f"idrid{pat}{i}", labels=grade_labels(g), grade=g,
                       gate=gate_pick("idrid", f"{pat}{i}", 0.3))


def src_messidor(raw):
    for i, r in enumerate(parquet_rows(f"{raw}/messidor2/data/*.parquet", ["label", "image"])):
        g = int(r["label"])
        yield dict(modality="fundus", source="messidor2", id=f"{i:05d}", data=r["image"]["bytes"],
                   split="test", patient=f"messidor{i}", labels=grade_labels(g), grade=g, gate=False)


def src_airogs(raw):
    for d, split in (("train set", "train"), ("validation set", "val"), ("test set", "test")):
        for cls in ("rg", "nrg"):
            for p in sorted(glob.glob(f"{raw}/airogs/{d}/{cls}/*.png")):
                n = os.path.splitext(os.path.basename(p))[0]
                rg = int(cls == "rg")
                yield dict(modality="fundus", source="airogs", id=n, path=p, split=split, patient=n,
                           labels=flab(glaucoma=rg, abnormal=1 if rg else -1), grade=-1,
                           gate=gate_pick("airogs", n, 0.05))


def src_peacein(raw):
    for split in ("train", "test"):
        for cdir in sorted(glob.glob(f"{raw}/peacein/{split}/*")):
            cls = os.path.basename(cdir)
            for p in sorted(glob.glob(f"{cdir}/*")):
                n = f"{split}_{cls[:12].replace(' ', '_')}_{os.path.splitext(os.path.basename(p))[0]}"
                if cls == "Pterygium":
                    yield dict(modality="other", source="pterygium", id=n, path=p, split=split,
                               patient=n, labels={}, grade=-1, gate=True)
                    continue
                s = split if split == "test" else ("val" if h01(n) < 0.1 else "train")
                yield dict(modality="fundus", source="peacein", id=n, path=p, split=s, patient=n,
                           labels=peacein_labels(cls), grade=-1, gate=gate_pick("peacein", n, 0.05))


def src_rfmid(raw):
    for split, pat in (("train", "train"), ("val", "validation"), ("test", "test")):
        for i, r in enumerate(parquet_rows(f"{raw}/rfmid/data/{pat}-*.parquet", ["Disease_Risk", "label", "image"])):
            vec = json.loads(r["label"]) if isinstance(r["label"], str) else list(r["label"])
            codes = {RFMID_CODES[k] for k, v in enumerate(vec) if int(v) == 1}
            yield dict(modality="fundus", source="rfmid", id=f"{pat}{i:04d}", data=r["image"]["bytes"],
                       split=split, patient=f"rfmid{pat}{i}", labels=rfmid_labels(codes, r["Disease_Risk"]),
                       grade=-1, gate=gate_pick("rfmid", f"{pat}{i}", 0.2), rfmid_codes=",".join(sorted(codes)))


def src_kermany(raw):
    for i, r in enumerate(parquet_rows(f"{raw}/kermany/data/test-*.parquet", ["label", "image"])):
        c = KERMANY[r["label"]]
        yield dict(modality="oct", source="kermany", id=f"test{i:04d}", data=r["image"]["bytes"], split="test",
                   patient=f"kt{i}", labels=kermany_labels(c), grade=-1, gate=gate_pick("kermany", f"t{i}", 0.3))
    quota = {"CNV": 7000, "DME": 7000, "DRUSEN": 7000, "NORMAL": 8000}
    totals = {"CNV": 37205, "DME": 11348, "DRUSEN": 8616, "NORMAL": 51140}
    for i, r in enumerate(parquet_rows(f"{raw}/kermany/data/train-*.parquet", ["label", "image"])):
        c = KERMANY[r["label"]]
        if h01(f"kermany-keep{i}") > quota[c] / totals[c]:
            continue
        # File names are CLASS-PATIENT-N.jpeg: split by patient so that no
        # patient has scans in both training and validation (the official
        # test set's 635 patients do not occur in the training pool at all).
        pid = re.match(r"^[A-Z]+-(\d+)-\d+\.jpe?g$", os.path.basename(r["image"]["path"])).group(1)
        yield dict(modality="oct", source="kermany", id=f"train{i:06d}", data=r["image"]["bytes"],
                   split="val" if h01(f"kermany-patient{pid}") < 0.05 else "train", patient=f"kp{pid}",
                   labels=kermany_labels(c), grade=-1, gate=gate_pick("kermany", i, 0.1))


def src_octdl(raw):
    rows = list(csv.DictReader(open(f"{raw}/octdl/OCTDL_labels.csv")))
    z = zipfile.ZipFile(f"{raw}/octdl/OCTDL.zip")
    names = {os.path.basename(n): n for n in z.namelist() if not n.endswith("/")}
    for r in rows:
        fn = r["file_name"]
        if fn not in names:
            continue
        n = os.path.splitext(fn)[0]
        # The public mirror has no patient IDs, so this split is per image:
        # scans of one patient can be in both training and test, which can
        # make OCTDL test results somewhat optimistic (stated on the website).
        yield dict(modality="oct", source="octdl", id=n, data=z.read(names[fn]),
                   split=split3(f"octdl{n}"), patient=n,
                   labels=octdl_labels(r["disease"], r["subcategory"], r["condition"]), grade=-1,
                   gate=gate_pick("octdl", n, 0.5), octdl_class=f"{r['disease']}/{r['subcategory']}/{r['condition']}")


def src_imagenette(raw):
    ps = sorted(glob.glob(f"{raw}/imagenette/imagenette2-320/*/*/*.JPEG"))
    for p in ps:
        n = os.path.splitext(os.path.basename(p))[0]
        if h01("in" + n) > 0.5:
            continue
        yield dict(modality="other", source="imagenette", id=n, path=p, split=split3("in" + n),
                   patient=n, labels={}, grade=-1, gate=True)


def src_cxr(raw):
    for i, r in enumerate(parquet_rows(f"{raw}/cxr/data/*.parquet", ["image"])):
        yield dict(modality="other", source="cxr", id=f"{i:04d}", data=r["image"]["bytes"],
                   split=split3(f"cxr{i}"), patient=f"cxr{i}", labels={}, grade=-1, gate=True)


SOURCES = {"odir": src_odir, "aptos": src_aptos, "eyepacs": src_eyepacs, "idrid": src_idrid,
           "messidor2": src_messidor, "airogs": src_airogs, "peacein": src_peacein, "rfmid": src_rfmid,
           "kermany": src_kermany, "octdl": src_octdl, "imagenette": src_imagenette, "cxr": src_cxr}


def bounded_imap(pool, fn, items, batch=48):
    """Like pool.imap but never holds more than `batch` decoded inputs in memory."""
    it = iter(items)
    while True:
        chunk = list(islice(it, batch))
        if not chunk:
            return
        yield from pool.map(fn, chunk, chunksize=2)


def main():
    raw, out = sys.argv[1], sys.argv[2]
    names = sys.argv[3:] or list(SOURCES)
    workers = int(os.environ.get("WORKERS", "3"))
    os.makedirs(out, exist_ok=True)
    for name in names:
        meta_path = os.path.join(out, f"meta_{name}.csv")
        if os.path.exists(meta_path):
            print("skip (exists)", meta_path, flush=True)
            continue
        rows, errors = [], []
        with Pool(workers, initializer=init, initargs=(out,)) as pool:
            for k, res in enumerate(bounded_imap(pool, process, SOURCES[name](raw))):
                if "error" in res:
                    errors.append(res["error"])
                    continue
                labels = res.pop("labels")
                for t, v in labels.items():
                    res[f"{'f' if res['modality'] == 'fundus' else 'o'}_{t}"] = v
                rows.append(res)
                if k % 1000 == 0:
                    print(name, k, flush=True)
        keys = sorted({k for r in rows for k in r})
        with open(meta_path + ".tmp", "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=keys)
            w.writeheader()
            w.writerows(rows)
        os.replace(meta_path + ".tmp", meta_path)
        print(f"{name}: {len(rows)} rows, {len(errors)} errors {errors[:3]}", flush=True)


if __name__ == "__main__":
    main()
