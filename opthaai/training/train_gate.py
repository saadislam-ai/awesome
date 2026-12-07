"""Train the image-type gate: fundus photo vs OCT B-scan vs anything else.

Usage: python train_gate.py CANON_DIR CKPT_DIR [epochs]

By Dr. Saad Islam
"""
from __future__ import annotations

import json
import os
import sys
import time

import numpy as np
import pandas as pd
import torch
import torch.nn.functional as F
import torchvision.transforms.v2 as T
from PIL import Image
from torch.utils.data import DataLoader, Dataset, WeightedRandomSampler

from models import make_gate, GATE_LABELS
from preprocess import MEAN, STD


class GateDS(Dataset):
    def __init__(self, df, canon, train):
        self.df, self.canon, self.train = df.reset_index(drop=True), canon, train
        self.aug = T.Compose([
            T.RandomResizedCrop(224, scale=(0.7, 1.0), ratio=(0.75, 1.33), antialias=True),
            T.RandomHorizontalFlip(),
            T.RandomApply([T.RandomRotation(15)], p=0.3),
            T.ColorJitter(0.3, 0.3, 0.3, 0.05),
            T.RandomGrayscale(0.1),
        ])
        self.mean = torch.tensor(MEAN, dtype=torch.float32)[:, None, None]
        self.std = torch.tensor(STD, dtype=torch.float32)[:, None, None]

    def __len__(self):
        return len(self.df)

    def __getitem__(self, i):
        r = self.df.iloc[i]
        x = torch.from_numpy(np.asarray(Image.open(os.path.join(self.canon, r.gate_path)).convert("RGB")).copy())
        x = x.permute(2, 0, 1)
        if self.train:
            x = self.aug(x)
        x = (x.float() / 255.0 - self.mean) / self.std
        return x, int(r.gate_label)


def main():
    canon, ckpt = sys.argv[1], sys.argv[2]
    epochs = int(sys.argv[3]) if len(sys.argv) > 3 else 4
    torch.set_num_threads(int(os.environ.get("THREADS", "4")))
    torch.manual_seed(0)
    os.makedirs(ckpt, exist_ok=True)
    df = pd.read_csv(os.path.join(canon, "index_gate.csv"), dtype={"id": str})
    tr, va, te = (df[df.split == s] for s in ("train", "val", "test"))
    counts = tr.gate_label.value_counts().to_dict()
    w = tr.gate_label.map(lambda c: 1.0 / counts[c]).values
    sampler = WeightedRandomSampler(torch.tensor(w, dtype=torch.double), num_samples=min(len(tr), 9000), replacement=True)
    dl = DataLoader(GateDS(tr, canon, True), batch_size=48, sampler=sampler, num_workers=2)
    model = make_gate(pretrained=True)
    opt = torch.optim.AdamW(model.parameters(), lr=1e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=1e-3, total_steps=epochs * len(dl), pct_start=0.15)

    def evaluate(part):
        model.eval()
        P, Y = [], []
        with torch.no_grad():
            for x, y in DataLoader(GateDS(part, canon, False), batch_size=128, num_workers=2):
                P.append(F.softmax(model(x), 1).numpy())
                Y.append(y.numpy())
        return np.concatenate(P), np.concatenate(Y)

    best = -1
    for ep in range(epochs):
        model.train()
        t0 = time.time()
        for b, (x, y) in enumerate(dl):
            loss = F.cross_entropy(model(x), y, label_smoothing=0.05)
            opt.zero_grad()
            loss.backward()
            opt.step()
            sched.step()
            if b % 50 == 0:
                print(f"ep {ep} {b}/{len(dl)} loss {float(loss):.4f} {time.time() - t0:.0f}s", flush=True)
        p, y = evaluate(va)
        bal = float(np.mean([(p[y == c].argmax(1) == c).mean() for c in range(3)]))
        print("val balanced acc", bal, flush=True)
        if bal > best:
            best = bal
            torch.save(model.state_dict(), os.path.join(ckpt, "gate.pt"))
    model.load_state_dict(torch.load(os.path.join(ckpt, "gate.pt")))
    p, y = evaluate(te)
    cm = np.zeros((3, 3), dtype=int)
    for a, b in zip(y, p.argmax(1)):
        cm[a, b] += 1
    conf = p.max(1)
    res = {"accuracy": round(float((p.argmax(1) == y).mean()), 4),
           "balanced_accuracy": round(float(np.mean([(p[y == c].argmax(1) == c).mean() for c in range(3)])), 4),
           "confusion": cm.tolist(), "labels": GATE_LABELS, "n_test": int(len(y)),
           "coverage_at_0.6": round(float((conf >= 0.6).mean()), 4),
           "accuracy_at_0.6": round(float((p.argmax(1) == y)[conf >= 0.6].mean()), 4)}
    print(json.dumps(res), flush=True)
    with open(os.path.join(ckpt, "gate_metrics.json"), "w") as f:
        json.dump(res, f, indent=1)


if __name__ == "__main__":
    main()
