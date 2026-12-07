"""Run the frozen early stages of the backbone once and cache their outputs.

CPU-only training is slow, so the network is split in two:
  frozen  = conv_stem, bn1, blocks[0..CUT]   (run once here, cached as float16)
  trainable tail = blocks[CUT+1..], conv_head, bn2, heads  (train_tail.py)
Training images get several cached views (view 0 = canonical image,
views >= 1 = random augmentations); val/test get view 0 only.

Usage: python cache_features.py fundus|oct CANON_DIR OUT_DIR

By Dr. Saad Islam
"""
from __future__ import annotations

import os
import sys
import time

import numpy as np
import pandas as pd
import torch
import torchvision.transforms.v2 as T
from PIL import Image
from torch.utils.data import DataLoader, Dataset

from models import CamNet, FUNDUS_TASKS, OCT_TASKS, DR_GRADES
from preprocess import MEAN, STD

CFG = {
    "fundus": dict(cut=5, views=2, size=384),
    "oct": dict(cut=4, views=2, size=256),
}


RARE_FUNDUS = ["f_retinal_detachment", "f_retinitis_pigmentosa", "f_disc_edema", "f_cscr", "f_amd",
               "f_cataract", "f_hypertensive", "f_rvo", "f_macular_scar"]


def h01(s: str) -> float:
    import hashlib
    return int(hashlib.sha1(s.encode()).hexdigest()[:8], 16) / 2 ** 32


def n_views(modality: str, r, default: int) -> int:
    """CPU budget: large single-condition pools get one cached view, the rest get `default`."""
    if modality != "fundus":
        return default
    if r.source in ("airogs", "eyepacs"):
        return 1
    if r.source == "peacein" and not any(r.get(c, -1) == 1 for c in RARE_FUNDUS):
        return 1
    return default


def build_pretrained(modality: str) -> CamNet:
    import timm
    if modality == "fundus":
        net = CamNet(len(FUNDUS_TASKS), len(DR_GRADES))
        src = timm.create_model("hf-hub:ClementP/FundusDRGrading-efficientnet_b0", pretrained=True)
    else:
        net = CamNet(len(OCT_TASKS))
        src = timm.create_model("efficientnet_b0.ra_in1k", pretrained=True)
    sd = {k: v for k, v in src.state_dict().items() if not k.startswith("classifier.")}
    missing, unexpected = net.trunk.load_state_dict(sd, strict=False)
    assert not unexpected and not missing, (missing, unexpected)
    return net


def frozen_forward(trunk, x, cut):
    x = trunk.bn1(trunk.conv_stem(x))
    for i in range(cut + 1):
        x = trunk.blocks[i](x)
    return x


def augment(modality: str):
    if modality == "fundus":
        return T.Compose([
            T.RandomHorizontalFlip(0.5),
            T.RandomAffine(degrees=20, translate=(0.03, 0.03), scale=(0.93, 1.07)),
            T.ColorJitter(0.25, 0.25, 0.2, 0.02),
            T.RandomApply([T.GaussianBlur(5, (0.1, 1.2))], p=0.25),
        ])
    return T.Compose([
        T.RandomHorizontalFlip(0.5),
        T.RandomAffine(degrees=6, translate=(0.04, 0.06), scale=(0.9, 1.1)),
        T.ColorJitter(0.25, 0.25),
        T.RandomApply([T.GaussianBlur(5, (0.1, 1.0))], p=0.2),
    ])


class Views(Dataset):
    def __init__(self, rows, canon, modality, seed=0):
        self.rows, self.canon, self.modality = rows, canon, modality
        self.aug = augment(modality)
        self.mean = torch.tensor(MEAN, dtype=torch.float32)[:, None, None]
        self.std = torch.tensor(STD, dtype=torch.float32)[:, None, None]
        self.seed = seed

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, i):
        path, view = self.rows[i]
        im = Image.open(os.path.join(self.canon, path)).convert("RGB")
        x = torch.from_numpy(np.asarray(im).copy()).permute(2, 0, 1)  # uint8 CHW
        if view > 0:
            torch.manual_seed(self.seed * 1_000_003 + i)
            x = self.aug(x)
        x = x.float() / 255.0
        return (x - self.mean) / self.std


def main():
    modality, canon, out = sys.argv[1], sys.argv[2], sys.argv[3]
    cfg = CFG[modality]
    torch.set_num_threads(int(os.environ.get("THREADS", "3")))
    os.makedirs(out, exist_ok=True)
    idx = pd.read_csv(os.path.join(canon, f"index_{modality}.csv"), dtype={"id": str})
    rows = []
    for i, r in idx.iterrows():
        if r.split != "train":
            rows.append((i, 0))
            continue
        n = n_views(modality, r, cfg["views"])
        if n == 1:
            # single cached view: canonical or augmented, chosen deterministically
            rows.append((i, 0 if h01(f"view{modality}{r.source}{r.id}") < 0.5 else 1))
        else:
            rows.extend((i, v) for v in range(n))
    rows_df = pd.DataFrame(rows, columns=["item", "view"])
    net = build_pretrained(modality).eval()
    torch.save(net.state_dict(), os.path.join(out, "init.pt"))
    with torch.no_grad():
        probe = frozen_forward(net.trunk, torch.zeros(1, 3, cfg["size"], cfg["size"]), cfg["cut"])
    shape = (len(rows), *probe.shape[1:])
    print("cache shape", shape, f"{np.prod(shape) * 2 / 1e9:.1f} GB", flush=True)
    mm = np.lib.format.open_memmap(os.path.join(out, "feats.npy"), mode="w+", dtype=np.float16, shape=shape)
    ds = Views([(idx.path[i], v) for i, v in rows], canon, modality)
    dl = DataLoader(ds, batch_size=32, num_workers=int(os.environ.get("LOADERS", "2")), shuffle=False)
    k, t0 = 0, time.time()
    with torch.no_grad():
        for b, x in enumerate(dl):
            f = frozen_forward(net.trunk, x, cfg["cut"])
            mm[k:k + len(f)] = f.numpy().astype(np.float16)
            k += len(f)
            if b % 50 == 0:
                rate = k / (time.time() - t0)
                print(f"{k}/{len(rows)} {rate:.1f} img/s eta {(len(rows) - k) / max(rate, 1e-6) / 60:.1f} min", flush=True)
    mm.flush()
    rows_df.to_csv(os.path.join(out, "rows.csv"), index=False)
    idx.to_csv(os.path.join(out, "index.csv"), index=False)
    with open(os.path.join(out, "DONE"), "w") as f:
        f.write(f"{shape}\n")
    print("done", time.time() - t0, flush=True)


if __name__ == "__main__":
    main()
