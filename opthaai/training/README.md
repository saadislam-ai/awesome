# OpthaAI model training

By Dr. Saad Islam

This folder reproduces the three models served by the website:

| model | architecture | input | outputs |
|---|---|---|---|
| `gate` | MobileNetV3-Small (ImageNet init) | 224 x 224 | fundus / OCT / other |
| `fundus` | EfficientNet-B0 (initialised from a public fundus DR grading model) | 384 x 384 | 13 multi-label conditions + 5-level DR grade + CAMs |
| `oct` | EfficientNet-B0 (ImageNet init) | 256 x 256 | 7 multi-label conditions + CAMs |

Everything runs on CPU. To make that practical, the early layers are frozen:
their outputs are computed once (with augmented views for training images)
and cached, then the late blocks, the conv head and the task heads are
trained on the cache.

## Pipeline

```bash
python -m venv venv && . venv/bin/activate
pip install -r requirements.txt

RAW=/data/raw CANON=/data/canon
python download.py                              # public datasets from the Hugging Face Hub
python prepare_data.py $RAW $CANON              # canonical preprocessing + harmonised labels
python build_index.py $CANON                    # de-duplication across sources, splits
python cache_features.py fundus $CANON feats_fundus
python cache_features.py oct $CANON feats_oct
python train_tail.py fundus feats_fundus checkpoints 10
python train_tail.py oct feats_oct checkpoints 8
python train_gate.py $CANON checkpoints 4
python evaluate.py fundus checkpoints && python evaluate.py oct checkpoints
python export_onnx.py --out onnx --ckpt checkpoints
python verify_onnx.py $RAW onnx                 # end-to-end check on raw test images
python make_manifest.py checkpoints onnx ../web/public/models $CANON 2026.12.0   # hashed copies + manifest
python make_parity_fixtures.py --models onnx ../web/tests/fixtures <real images> # JS parity fixtures
```

## Key design decisions

* **One canonical preprocessing** (`preprocess.py`) shared bit for bit with the
  browser (`web/src/lib/preprocess.ts`), verified by fixture tests.
* **Partial labels**: each dataset only labels some conditions. Unknown
  targets are stored as -1 and masked out of the loss, so a DR grading
  dataset never teaches the model that an image has "no glaucoma".
* **De-duplication**: a 256-bit difference hash of every canonical image is
  compared across all datasets; training images that nearly duplicate any
  validation or test image are removed (public fundus collections often
  re-share the same pictures).
* **Calibration and thresholds**: Platt scaling per condition on validation
  data; the "screen" threshold targets 90 percent sensitivity and the "high"
  threshold 95 percent specificity on validation data.
* **Evaluation**: held-out official test splits where they exist, patient
  level splits for ODIR, and Messidor-2 as a fully external DR test set.

## Data sources

ODIR-5K, APTOS 2019, EyePACS (Kaggle DR), IDRiD, Messidor-2,
EyePACS-AIROGS-light, RFMiD, a public multi-class fundus collection
(Peacein/color-fundus-eye), Kermany et al. 2018 OCT, OCTDL; for the gate
negatives Imagenette and a chest X-ray set. See the manifest and the Models
page on the website for licenses, counts and per-condition metrics.
