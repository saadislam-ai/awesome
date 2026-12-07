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
python export_onnx.py --out onnx --ckpt checkpoints
python -I deployed_logits.py $RAW onnx checkpoints fundus   # val/test logits on the deployed path
python -I deployed_logits.py $RAW onnx checkpoints oct
python evaluate.py fundus checkpoints && python evaluate.py oct checkpoints
python verify_onnx.py $RAW onnx checkpoints     # end-to-end check on raw test images
python make_manifest.py checkpoints onnx ../web/public/models $CANON 2026.12.0   # hashed copies + manifest
python make_parity_fixtures.py --models onnx ../web/tests/fixtures <real images> # JS parity fixtures
python make_sample_expectations.py ../web                                        # expected sample results (bands, overall band, borderline findings) for the e2e test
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
* **Calibration and thresholds** (`evaluate.py`): Platt scaling per condition
  on validation data. The Possible cut-off ("screen") usually keeps at least
  about 90 percent validation sensitivity, the Likely cut-off ("high") about
  95 percent specificity; both are clamped so a band never contradicts the
  percentage shown (50 percent or more is never Low, 90 percent or more is
  always Likely, Likely always means at least 50 percent). If fewer than 80
  percent of the validation images without the condition would stay Low,
  "screen" is raised to the 80 percent specificity point
  (`operating_points.spec80`, `specificity_floor_applied: true`), at the cost
  of sensitivity, so a weaker model does not flag most healthy eyes.
* **DR by severity**: on DR-graded test sets the DR and any-abnormality
  results also give the sensitivity for mild DR and for moderate or worse
  DR (`sensitivity_mild`, `sensitivity_referable`). Mild DR is missed far
  more often than moderate or worse DR (most clearly on the external
  Messidor-2 set), and the website says so next to every DR result.
* **Overall result** (`evaluate.py`, `overall_band()` and `overall_outcomes()`):
  the band shown at the top of a result is the band of the any-abnormality
  score, raised to Likely when any single condition is Likely. A condition in
  its Possible band is a borderline finding and does not raise it: each
  Possible cut-off targets about 90 percent sensitivity, so with a dozen
  conditions most healthy eyes cross at least one, and raising the overall
  band for each made an overall Possible more common in healthy eyes than in
  eyes with disease. `<model>_metrics.json` stores how often each overall band
  came up on test images without and with a condition ("overall", with the
  Low results that listed a borderline finding, and per condition in
  "borderline_by_condition": how often a Low result listed that condition as
  borderline in images without any condition and in images with that
  condition), and `make_manifest.py` copies it into the manifest
  (`models.<m>.overall`; for an older metrics file it recomputes
  "borderline_by_condition" from `<model>_preds.npz` and checks the rest
  matches). A borderline finding keeps its condition's own next-step urgency
  on the website: for optic disc edema, for one, a Low result with it as a
  borderline finding was far more common in eyes with disc edema than in eyes
  without any condition. "Without any condition" follows the graders' labels:
  in the DR grading sets (APTOS 2019, EyePACS, IDRiD, Messidor-2) it means no
  DR was found, which the manifest marks with `graded_only_for`.
* **Fair metrics**: calibration, thresholds and headline test metrics use only
  datasets that contain both images with and without the condition, so a
  model cannot score well by recognising which dataset (camera) an image came
  from. Every dataset is also reported on its own, with sensitivity and
  specificity at the published cut-offs, test-set calibration and the share
  of images with the condition in each band. A condition is marked
  experimental when data are thin or it does clearly worse on any dataset.
* **Evaluation**: held-out official test splits where they exist, patient
  level splits for ODIR and Kermany, and Messidor-2 as a fully external DR
  test set. OCTDL has no patient IDs in its public copy, so its split is per
  image and its results may be somewhat optimistic.
* **Metrics of the deployed pipeline** (`deployed_logits.py`): training uses
  cached features of JPEG copies of the preprocessed images, but the website
  runs the ONNX model on the user's original image with no JPEG step, and the
  two paths give slightly different scores (fundus: about 0.28 mean absolute
  logit difference). So every validation and test image is run again through
  the exact browser pipeline (raw image, `preprocess.py`, ONNX Runtime), and
  calibration, cut-offs and all published metrics come from those scores.
  The shift between the two paths is saved in `<model>_path_shift.json`.
* **End-to-end check** (`verify_onnx.py`): the exported ONNX models are run on
  raw test images and compared image by image with the logits used for
  evaluation, so preprocessing or export drift cannot go unnoticed.

## Data sources

ODIR-5K, APTOS 2019, EyePACS (Kaggle DR), IDRiD, Messidor-2,
EyePACS-AIROGS-light, RFMiD, a public multi-class fundus collection
(Peacein/color-fundus-eye), Kermany et al. 2018 OCT, OCTDL; for the gate
negatives Imagenette and a chest X-ray set. See the manifest and the Models
page on the website for licenses, counts and per-condition metrics.
