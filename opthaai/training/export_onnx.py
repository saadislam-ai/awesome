"""Export trained (or stub) OpthaAI models to ONNX for in-browser inference.

Usage:
    python export_onnx.py --out onnx --ckpt checkpoints         # trained checkpoints
    python export_onnx.py --out onnx --stub                     # random weights, same I/O

Then publish to the website with make_manifest.py (content-hashed copies).

By Dr. Saad Islam
"""
from __future__ import annotations

import argparse
import os

import numpy as np
import onnx
import onnxruntime as ort
import torch

from models import CamNet, ExportWrapper, make_gate, FUNDUS_TASKS, OCT_TASKS, DR_GRADES
from preprocess import FUNDUS_SIZE, OCT_SIZE, GATE_SIZE


def export(module: torch.nn.Module, size: int, path: str, out_names: list[str]):
    module.eval()
    x = 0.5 * torch.randn(1, 3, size, size)  # roughly the range of normalised images
    torch.onnx.export(
        module, (x,), path, input_names=["input"], output_names=out_names,
        opset_version=17, do_constant_folding=True, dynamo=False,
    )
    m = onnx.load(path)
    onnx.checker.check_model(m)
    sess = ort.InferenceSession(path, providers=["CPUExecutionProvider"])
    with torch.no_grad():
        ref = module(x)
    ref = ref if isinstance(ref, (tuple, list)) else (ref,)
    got = sess.run(None, {"input": x.numpy()})
    for name, r, g in zip(out_names, ref, got):
        diff = float(np.abs(r.numpy() - g).max())
        rel = diff / (float(np.abs(r.numpy()).max()) + 1.0)
        print(f"{os.path.basename(path)}:{name} shape={tuple(g.shape)} max|torch-onnx|={diff:.2e} rel={rel:.2e}")
        assert rel < 1e-4, rel
    print(f"wrote {path} ({os.path.getsize(path) / 1e6:.1f} MB)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--ckpt", default="checkpoints")
    ap.add_argument("--stub", action="store_true")
    ap.add_argument("--only", nargs="*", default=["gate", "fundus", "oct"])
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)

    if "gate" in a.only:
        gate = make_gate()
        if not a.stub:
            gate.load_state_dict(torch.load(os.path.join(a.ckpt, "gate.pt"), map_location="cpu"))
        export(gate, GATE_SIZE, os.path.join(a.out, "gate.onnx"), ["logits"])

    if "fundus" in a.only:
        net = CamNet(len(FUNDUS_TASKS), len(DR_GRADES))
        if not a.stub:
            net.load_state_dict(torch.load(os.path.join(a.ckpt, "fundus.pt"), map_location="cpu"))
        export(ExportWrapper(net), FUNDUS_SIZE, os.path.join(a.out, "fundus.onnx"),
               ["logits", "cam", "grade_logits"])

    if "oct" in a.only:
        net = CamNet(len(OCT_TASKS))
        if not a.stub:
            net.load_state_dict(torch.load(os.path.join(a.ckpt, "oct.pt"), map_location="cpu"))
        export(ExportWrapper(net), OCT_SIZE, os.path.join(a.out, "oct.onnx"), ["logits", "cam"])


if __name__ == "__main__":
    main()
