"""Merge per-source metadata, remove train images that duplicate val/test
images (across all sources), subsample very large negative pools and write
index_<modality>.csv files used by feature caching and training.

Usage: python build_index.py CANON_DIR

By Dr. Saad Islam
"""
from __future__ import annotations

import glob
import hashlib
import os
import sys
from multiprocessing import Pool

import numpy as np
import pandas as pd
from PIL import Image

import preprocess as P

CANON = None
DUP_THRESHOLD = 12  # hamming distance out of 256 bits, chosen from the printed histograms


def h01(s: str) -> float:
    return int(hashlib.sha1(s.encode()).hexdigest()[:8], 16) / 2 ** 32


def hash256(rel: str) -> np.ndarray:
    im = np.asarray(Image.open(os.path.join(CANON, rel)).convert("L"), dtype=np.float64)
    s = P.area_resize(im, 17, 16)
    bits = (s[:, 1:] > s[:, :-1]).reshape(-1)
    return np.packbits(bits).view(">u8").astype(np.uint64)  # 4 x uint64


def init(c):
    global CANON
    CANON = c


def min_dist(q: np.ndarray, ref: np.ndarray, chunk: int = 512):
    """For each row of q (n x 4 uint64) return min hamming distance to ref and argmin."""
    best = np.full(len(q), 999, dtype=np.int32)
    arg = np.full(len(q), -1, dtype=np.int64)
    for i in range(0, len(q), chunk):
        x = q[i:i + chunk, None, :] ^ ref[None, :, :]
        d = np.bitwise_count(x).sum(axis=2)
        best[i:i + chunk] = d.min(axis=1)
        arg[i:i + chunk] = d.argmin(axis=1)
    return best, arg


def build(modality: str, canon: str, workers: int = 3):
    metas = []
    for f in sorted(glob.glob(os.path.join(canon, "meta_*.csv"))):
        m = pd.read_csv(f, dtype={"id": str})
        metas.append(m[m.modality == modality])
    df = pd.concat(metas, ignore_index=True)
    df = df[df.path.notna() & (df.path != "")].reset_index(drop=True)
    print(modality, "rows", len(df), df.groupby(["source", "split"]).size().to_dict(), flush=True)

    with Pool(workers, initializer=init, initargs=(canon,)) as pool:
        hashes = np.stack(pool.map(hash256, df.path.tolist(), chunksize=64))

    tr = np.nonzero(df.split.values == "train")[0]
    ev = np.nonzero(df.split.values != "train")[0]
    d_ev, a_ev = min_dist(hashes[ev], hashes[tr])
    # Histogram per (eval source, nearest train source) to choose the threshold.
    near_src = df.source.values[tr][a_ev]
    hist = pd.DataFrame({"ev": df.source.values[ev], "tr": near_src, "d": d_ev})
    print("min distance eval->train, quantiles by eval source:")
    print(hist.groupby("ev").d.describe(percentiles=[0.01, 0.05, 0.5]).to_string(), flush=True)
    print("counts of eval images with a train neighbour at distance <= k:")
    for k in (2, 4, 6, 8, 10, 12, 16, 20, 24):
        print(k, int((d_ev <= k).sum()), hist[hist.d <= k].groupby(["ev", "tr"]).size().to_dict())
    dup_train = set(tr[a_ev[d_ev <= DUP_THRESHOLD]].tolist())
    # Also drop any further train items near-identical to the removed ones' eval twins:
    # do a second pass from eval to train with the removed items excluded.
    keep_tr = np.array([i for i in tr if i not in dup_train])
    if len(keep_tr):
        d2, a2 = min_dist(hashes[ev], hashes[keep_tr])
        dup_train |= set(keep_tr[a2[d2 <= DUP_THRESHOLD]].tolist())
    print(f"removing {len(dup_train)} train images that duplicate val/test images", flush=True)
    df["dup_removed"] = False
    df.loc[sorted(dup_train), "dup_removed"] = True

    # Subsample very large homogeneous negative pools (keeps training balanced and fast).
    drop = np.zeros(len(df), dtype=bool)
    if modality == "fundus":
        is_tr = df.split == "train"
        a = is_tr & (df.source == "airogs") & (df.f_glaucoma == 0)
        fa = 5000 / max(1, int(a.sum()))
        drop |= a & np.array([h01("airogs" + str(i)) > fa for i in df.id])
        e = is_tr & (df.source == "eyepacs") & (df.grade == 0)
        fe = 2500 / max(1, int(e.sum()))
        drop |= e & np.array([h01("eyepacs" + str(i)) > fe for i in df.id])
    df["subsampled_out"] = drop
    out = df[~df.dup_removed & ~df.subsampled_out].reset_index(drop=True)
    out.to_csv(os.path.join(canon, f"index_{modality}.csv"), index=False)
    print(modality, "final", len(out), out.groupby(["source", "split"]).size().to_dict(), flush=True)

    if modality == "fundus":
        cols = [c for c in out.columns if c.startswith("f_")]
    else:
        cols = [c for c in out.columns if c.startswith("o_")]
    for sp in ("train", "val", "test"):
        s = out[out.split == sp]
        print(sp, {c: (int((s[c] == 1).sum()), int((s[c] == 0).sum())) for c in cols}, flush=True)


def build_gate(canon: str):
    metas = [pd.read_csv(f, dtype={"id": str}) for f in sorted(glob.glob(os.path.join(canon, "meta_*.csv")))]
    df = pd.concat(metas, ignore_index=True)
    df = df[df.gate_path.notna() & (df.gate_path != "")].reset_index(drop=True)
    df["gate_label"] = df.modality.map({"fundus": 0, "oct": 1, "other": 2})
    df[["source", "id", "split", "gate_path", "gate_label"]].to_csv(os.path.join(canon, "index_gate.csv"), index=False)
    print("gate", df.groupby(["gate_label", "split"]).size().to_dict())


if __name__ == "__main__":
    canon = sys.argv[1]
    what = sys.argv[2:] or ["fundus", "oct", "gate"]
    for m in what:
        if m == "gate":
            build_gate(canon)
        else:
            build(m, canon)
