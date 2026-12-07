"""Train the trainable tail (late blocks + conv head + task heads) on cached features.

Multi-source, partially labelled multi-label training: targets of -1 are
masked out of the binary cross-entropy. The fundus model also learns a
5-level DR grade head where a grade is known.

Usage: python train_tail.py fundus|oct FEAT_DIR CKPT_DIR [epochs]

By Dr. Saad Islam
"""
from __future__ import annotations

import json
import math
import os
import sys
import time

import numpy as np
import pandas as pd
import torch
import torch.nn as nn
import torch.nn.functional as F
from sklearn.metrics import roc_auc_score

from models import CamNet, FUNDUS_TASKS, OCT_TASKS, DR_GRADES
from cache_features import CFG


class Tail(nn.Module):
    def __init__(self, net: CamNet, cut: int):
        super().__init__()
        self.net, self.cut = net, cut
        self.feat_noise = nn.Dropout2d(0.05)

    def forward(self, f):
        t = self.net.trunk
        x = self.feat_noise(f)
        for i in range(self.cut + 1, len(t.blocks)):
            x = t.blocks[i](x)
        x = t.bn2(t.conv_head(x))
        return self.net.forward_from_features(x)

    def trainable(self):
        t = self.net.trunk
        body = [p for i in range(self.cut + 1, len(t.blocks)) for p in t.blocks[i].parameters()]
        body += list(t.conv_head.parameters()) + list(t.bn2.parameters())
        heads = list(self.net.head.parameters())
        if self.net.grade_head is not None:
            heads += list(self.net.grade_head.parameters())
        return body, heads


def sample_weights(idx: pd.DataFrame, cols: list[str]) -> np.ndarray:
    n_src = idx.source.map(idx.source.value_counts()).values.astype(np.float64)
    w = 1.0 / np.sqrt(n_src)
    y = idx[cols].values
    n_pos = (y == 1).sum(axis=0).astype(np.float64)
    boost_t = np.minimum(5.0, np.sqrt(1000.0 / np.maximum(n_pos, 1.0)))
    boost_t = np.maximum(boost_t, 1.0)
    boost = np.where(y == 1, boost_t[None, :], 1.0).max(axis=1)
    return w * boost


def auc_table(logits, y, cols, min_n=10):
    out = {}
    for j, c in enumerate(cols):
        m = y[:, j] >= 0
        pos, neg = int((y[m, j] == 1).sum()), int((y[m, j] == 0).sum())
        if pos >= min_n and neg >= min_n:
            out[c] = float(roc_auc_score(y[m, j], logits[m, j]))
    return out


def main():
    modality, feat_dir, ckpt_dir = sys.argv[1], sys.argv[2], sys.argv[3]
    epochs = int(sys.argv[4]) if len(sys.argv) > 4 else 10
    cfg = CFG[modality]
    torch.set_num_threads(int(os.environ.get("THREADS", "4")))
    torch.manual_seed(0)
    np.random.seed(0)
    os.makedirs(ckpt_dir, exist_ok=True)

    tasks = FUNDUS_TASKS if modality == "fundus" else OCT_TASKS
    pre = "f_" if modality == "fundus" else "o_"
    cols = [pre + t for t in tasks]
    idx = pd.read_csv(os.path.join(feat_dir, "index.csv"), dtype={"id": str})
    rows = pd.read_csv(os.path.join(feat_dir, "rows.csv"))
    feats = np.load(os.path.join(feat_dir, "feats.npy"), mmap_mode="r")
    y_all = idx[cols].fillna(-1).values.astype(np.float32)
    g_all = idx.grade.fillna(-1).values.astype(np.int64) if modality == "fundus" else None

    # row lookup: item -> list of cached rows (views)
    views = {}
    for r, (item, v) in enumerate(zip(rows.item.values, rows.view.values)):
        views.setdefault(item, []).append(r)
    train_items = np.array([i for i in range(len(idx)) if idx.split[i] == "train"])
    val_items = np.array([i for i in range(len(idx)) if idx.split[i] == "val"])
    test_items = np.array([i for i in range(len(idx)) if idx.split[i] == "test"])
    w = sample_weights(idx.iloc[train_items], cols)
    w = w / w.sum()
    print(modality, "train/val/test items", len(train_items), len(val_items), len(test_items), flush=True)

    net = CamNet(len(tasks), len(DR_GRADES) if modality == "fundus" else 0)
    net.load_state_dict(torch.load(os.path.join(feat_dir, "init.pt"), map_location="cpu"))
    tail = Tail(net, cfg["cut"])
    body, heads = tail.trainable()
    bs = 64
    per_epoch = int(os.environ.get("SAMPLES_PER_EPOCH", len(train_items)))
    steps_per_epoch = max(1, min(per_epoch, len(train_items) * 4) // bs)
    total = epochs * steps_per_epoch
    opt = torch.optim.AdamW([{"params": body, "lr": 4e-4}, {"params": heads, "lr": 2e-3}], weight_decay=1e-4)
    base = [g["lr"] for g in opt.param_groups]
    warm = min(300, total // 10)

    def lr_at(step):
        if step < warm:
            return step / warm
        p = (step - warm) / max(1, total - warm)
        return 0.5 * (1 + math.cos(math.pi * p)) * 0.98 + 0.02

    def batch_feats(rws):
        order = np.argsort(rws)
        f = torch.from_numpy(np.asarray(feats[np.asarray(rws)[order]], dtype=np.float32))
        inv = np.empty_like(order)
        inv[order] = np.arange(len(order))
        return f[torch.from_numpy(inv)]

    def predict(items):
        tail.eval()
        L, G = [], []
        with torch.no_grad():
            for i in range(0, len(items), 128):
                its = items[i:i + 128]
                f = batch_feats([views[k][0] for k in its])
                lo, gr = tail(f)
                L.append(lo.numpy())
                if gr is not None:
                    G.append(gr.numpy())
        return np.concatenate(L), (np.concatenate(G) if G else None)

    rng = np.random.default_rng(0)
    best, best_ep, step, hist = -1.0, -1, 0, []
    for ep in range(epochs):
        tail.train()
        t0, tl, tn = time.time(), 0.0, 0
        draw = rng.choice(train_items, size=steps_per_epoch * bs, replace=True, p=w)
        for b in range(steps_per_epoch):
            its = draw[b * bs:(b + 1) * bs]
            rws = [views[k][rng.integers(len(views[k]))] for k in its]
            f = batch_feats(rws)
            y = torch.from_numpy(y_all[its])
            for g, lr0 in zip(opt.param_groups, base):
                g["lr"] = lr0 * lr_at(step)
            logits, gl = tail(f)
            m = (y >= 0).float()
            bce = F.binary_cross_entropy_with_logits(logits, y.clamp(min=0), reduction="none")
            loss = (bce * m).sum() / m.sum().clamp(min=1)
            if gl is not None:
                g = torch.from_numpy(g_all[its])
                gm = g >= 0
                if gm.any():
                    loss = loss + 0.5 * F.cross_entropy(gl[gm], g[gm], label_smoothing=0.05)
            opt.zero_grad()
            loss.backward()
            opt.step()
            step += 1
            tl += float(loss.detach()) * len(its)
            tn += len(its)
            if b % 100 == 0:
                print(f"ep {ep} step {b}/{steps_per_epoch} loss {tl / tn:.4f} {tn / (time.time() - t0):.1f} img/s", flush=True)
        vl, vg = predict(val_items)
        aucs = auc_table(vl, y_all[val_items], cols)
        score = float(np.mean(list(aucs.values())))
        rec = {"epoch": ep, "loss": tl / tn, "val_mean_auc": score, "val_auc": aucs, "sec": time.time() - t0}
        if vg is not None:
            gm = g_all[val_items] >= 0
            from sklearn.metrics import cohen_kappa_score
            rec["val_qwk"] = float(cohen_kappa_score(g_all[val_items][gm], vg[gm].argmax(1), weights="quadratic"))
        hist.append(rec)
        print(json.dumps(rec), flush=True)
        if score > best:
            best, best_ep = score, ep
            torch.save(net.state_dict(), os.path.join(ckpt_dir, f"{modality}.pt"))
    print("best epoch", best_ep, best, flush=True)

    net.load_state_dict(torch.load(os.path.join(ckpt_dir, f"{modality}.pt"), map_location="cpu"))
    out = {}
    for name, items in (("val", val_items), ("test", test_items)):
        lo, gr = predict(items)
        out[f"{name}_logits"] = lo
        out[f"{name}_labels"] = y_all[items]
        out[f"{name}_source"] = np.array([str(v) for v in idx.source.values[items]], dtype=str)
        out[f"{name}_id"] = np.array([str(v) for v in idx.id.values[items]], dtype=str)
        if gr is not None:
            out[f"{name}_grade_logits"] = gr
            out[f"{name}_grade"] = g_all[items]
    np.savez(os.path.join(ckpt_dir, f"{modality}_preds.npz"), **out)
    with open(os.path.join(ckpt_dir, f"{modality}_history.json"), "w") as f:
        json.dump({"history": hist, "best_epoch": best_ep, "tasks": tasks}, f, indent=1)


if __name__ == "__main__":
    main()
