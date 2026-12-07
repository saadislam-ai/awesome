# OpthaAI model interface (contract between training and the website)

By Dr. Saad Islam

All inference runs in the browser with `onnxruntime-web`. Images never leave the
user's device. Three ONNX models live in `web/public/models/` together with
`manifest.json`, which is the single source of truth for files, input sizes,
task lists, calibration, thresholds and validation metrics. The website must be
fully data driven by the manifest: never hard code task lists or metrics.

While the real models train, the folder holds **stub** models (random weights,
`"stub": true` in the manifest) with exactly the final input and output
signatures. The UI must show a clear banner "Demo models: predictions are
random" whenever `manifest.stub === true`.

## 1. ONNX models

| model | input `input` | outputs |
|---|---|---|
| `gate.onnx` | float32 `[1,3,224,224]` | `logits` `[1,3]` softmax over `gate.labels` = `["fundus","oct","other"]` |
| `fundus.onnx` | float32 `[1,3,384,384]` | `logits` `[1,T]`, `cam` `[1,T,12,12]`, `grade_logits` `[1,5]` |
| `oct.onnx` | float32 `[1,3,256,256]` | `logits` `[1,T]`, `cam` `[1,T,8,8]` |

`T` = number of tasks of that model, in manifest order (`models.<m>.tasks`).

On the website the files are published under content-hashed names
(`gate-<sha8>.onnx`, `fundus-<sha8>.onnx`, `oct-<sha8>.onnx`, where `<sha8>` is the
first 8 hex digits of the file's SHA-256). The page loads whatever name the
manifest's `file` field gives; `manifest.json` itself is always revalidated.
Output names are also given in the manifest (`outputs`). Tensors are NCHW.

### Probabilities

For task `i` with raw logit `z`: `p = sigmoid(a * z + b)` where
`{a, b} = tasks[i].calibration`. These are independent (multi-label)
probabilities, they do not sum to 1.

DR severity (fundus only): `softmax(grade_logits)` over `grade.labels`
(No DR, Mild NPDR, Moderate NPDR, Severe NPDR, Proliferative DR). Show it as a
distribution plus the most likely grade, and only as supporting detail of the
`dr` task.

### Risk bands (per task, on the calibrated probability `p`)

* `p < thresholds.screen` : **Low**
* `thresholds.screen <= p < thresholds.high` : **Possible** (consider an eye exam)
* `p >= thresholds.high` : **Likely** (see an eye care professional)

`screen` usually keeps at least about 90 percent sensitivity on validation
data and `high` targets about 95 percent specificity (`training/evaluate.py`,
`thresholds()`). When the validation classes barely overlap, the 95 percent
specificity point lies below the 90 percent sensitivity point; then the lower
of the two is `screen` and the higher is `high`. `screen` is capped at 0.5
and raised to 0.05 only when validation sensitivity stays at or above 90
percent there. Then, if fewer than 80 percent of the validation images
without the condition would stay Low, `screen` is raised to the 80 percent
specificity point (`operating_points.spec80`, `specificity_floor_applied:
true`), at the cost of sensitivity: a weaker model must not flag most healthy
eyes. `high` is clamped to [0.5, 0.9] and never below `screen`. So a band
never contradicts the percentage shown: 50 percent or more is never Low, 90
percent or more is always Likely, and Likely always means at least 50
percent. Tasks with too few validation images keep the defaults 0.3 and 0.7.

`tasks[].validation.operating_points` holds the starting points `sens90`,
`spec95` and `spec80`, the flags `screen_floor_applied` (raised to 0.05) and
`specificity_floor_applied` (raised to `spec80`), and the validation
`sensitivity` and `specificity` at the final `screen` (`_high`: at `high`).
When `specificity_floor_applied` is true the website must say that the
Possible cut-off was raised and that it catches fewer cases (validation
sensitivity below 90 percent).

Percentages are calibrated on the validation images, whose mix of healthy
and diseased eyes (`tasks[].validation.prevalence`) is not that of any real
population. They are model estimates, not the chance that a person has the
disease; the website must say so.

Test metrics (`tasks[].metrics`) use only datasets that have both images
with and without the condition (`test_sets`); one-class datasets are listed
in `other_test_sets` and reported in `per_source` only. Each `per_source`
entry has `n_pos`, `n_neg`, `informative`, `sensitivity` (+ `_ci`, `_high`),
`specificity` (+ `_ci`, `_high`) and, with at least 5 of each class, `auc`,
`auc_ci` and `test_calibration` (`brier`, `intercept`, `slope`; intercept 0
and slope 1 is perfect, a negative intercept means percentages that are too
high). On datasets graded for DR severity (APTOS 2019, IDRiD, Messidor-2) the
`dr` and `abnormal` entries also have `sensitivity_mild` (+ `_ci`, `n_mild`:
grade 1) and `sensitivity_referable` (+ `_ci`, `n_referable`: grade 2 or
more, the stage that needs referral). The pooled sensitivity hides that mild
DR is missed far more often; the website must show both. The pooled metrics also have `test_calibration` and `bands`
(`low` / `possible` / `likely`: number of test images and how many had the
condition).

Tasks with `experimental: true` have limited or less reliable validation
data (`experimental_reason` says why): label them "experimental" and never
show them as the headline finding unless no non-experimental task is above
`screen`.

The task with key `abnormal` is the overall "any abnormality" score. Show it as
the summary at the top of the result, not in the per-disease list.

### Overall result

The band at the top of a result is the **overall result**: the band of the
`abnormal` task, raised to Likely when any single condition (experimental or
not) is Likely (`training/evaluate.py`, `overall_band()`; the website's
`web/src/lib/results.ts` follows the same rule). A condition in the Possible
band does **not** raise it: it is shown as a *borderline finding*, named in
the summary, and its own row still says Possible. Without an `abnormal` task
the overall band is the highest condition band.

Why: every condition's Possible cut-off targets about 90 percent sensitivity,
so with a dozen conditions most healthy eyes cross at least one of them. When
every Possible condition raised the overall band, most fundus test photos of
eyes without any condition came out Possible or Likely, and an overall
Possible was more common in eyes without a condition than in eyes with one.

Whatever the overall band, every condition at Possible or above keeps its
condition-specific warning signs (symptoms that need same-day or emergency
care, for example a curtain over the vision for a retinal detachment), and
the headline rule above still applies. A borderline finding also keeps its
own advice from the conditions guide when it sets the next step (the same
conditions count as on a Possible result: non-experimental ones, and an
experimental one that is the headline): on a Low result a borderline optic
disc swelling still asks for a doctor the same or the next day, a
borderline diabetic retinopathy for a check within a few weeks. Only
borderline findings whose guide urgency is routine are left to the next
routine eye exam. Whenever one finding makes the next step more urgent
than the advice of the overall band (on any band), the top of the result
never reads softer than that next step (`overallMessageFor` in
`web/src/features/analyzer/advice.ts`): instead of "No strong signs of eye
disease were found" (Low), "An eye examination is the way to find out"
(Possible) or "checked ... soon" (Likely) it says that one finding needs
attention, names it (a borderline finding as uncertain) and gives the next
step's title and time frame. A Low result is then not shown in green; the
overall band does not change. The borderline note, the screen reader
announcement, the printed card and the JSON report (`next_step`: title,
level, time frame, condition key) say the same. The reason is in the test
data: for some conditions (optic
disc edema: 14 of 170 test photos with it, against 33 of 2,724 without any
condition) a Low result with that borderline finding is far more common in
eyes that have the condition, so it is not reassuring. The result card
quotes, for each borderline finding it names, that condition's own numbers
(`borderline_by_condition`), never the pooled share of Low results with any
borderline finding. It calls a borderline finding more common with the
condition only from 1.25 times the share without any condition
(`BORDERLINE_MORE_COMMON_RATIO` in `web/src/components/content/modelCard.ts`);
closer shares (glaucoma: 113 of 720 against 416 of 2,724) are described as
about as common, so that the borderline finding cannot tell the two apart.

`models.<m>.overall` (optional; absent in the stub and older manifests) holds
the test outcomes of this rule, copied unchanged from `<model>_metrics.json`
by `make_manifest.py`:

* `rule`: `"abnormal band, raised to likely when any condition is likely"`;
* `test_sets`: the datasets with images both with and without a condition
  (by the `abnormal` label), pooled in `no_condition` and `condition`;
* `no_condition`, `condition`: `{ n, low, possible, likely,
  low_with_borderline }`, the number of test images and how many got each
  overall band; `low_with_borderline` counts the Low results that listed at
  least one borderline (Possible) condition;
* `borderline_by_condition` (optional): per condition key, `{ no_condition:
  { n, low_with_borderline }, condition: { n, low_with_borderline } }`,
  pooled over the same `test_sets`: of the images without any condition
  (`abnormal` label 0) and of the images with that condition (its own label
  1), how many got a Low overall result that listed this condition as a
  borderline finding;
* `per_source`: the `no_condition` and `condition` entries for each dataset.

"Without any condition" follows the graders' labels. Datasets graded for one
condition only carry `graded_only_for` (for example `"diabetic
retinopathy"` for APTOS 2019, EyePACS, IDRiD and Messidor-2, whose grade 0
images count as without any condition) and a `note`; the website says so
next to the overall numbers.

The website quotes how often each overall result came up in test images
without and with a condition (result card, Models page, FAQ) only from these
numbers, with the counts; without them it shows nothing or "pending", never
invented numbers.

### Heatmaps (class activation maps)

`cam[0, i]` is a `h x w` grid of logits for task `i` (its spatial mean equals
the task logit). To draw it: take the grid, min-max normalise it to 0..1 (if
max == min, draw nothing), upsample bilinearly to the displayed model input
canvas, map through a perceptual colormap (e.g. turbo or inferno) with alpha
roughly proportional to the value, and overlay it on the **preprocessed canvas**
(the exact 384x384 or 256x256 image the model saw, before normalisation),
because the CAM is aligned with that canvas, not with the original upload.
Let the user pick which task's heatmap to show (default: highest `p`
non-abnormal task) and toggle opacity.

## 2. Preprocessing (must match `training/preprocess.py` exactly)

Reference implementation: `opthaai/training/preprocess.py`. The TypeScript port
lives in `web/src/lib/preprocess.ts` and must be a pure function module that
works on `{ data: Uint8ClampedArray /* RGBA */, width, height }` with no DOM
dependency, so it runs in a Web Worker and in Node tests. It must reproduce the
Python tensors within `1e-4` absolute error (`web/tests/fixtures/expected.json`).

Decoding: browser decodes the file (createImageBitmap with
`imageOrientation: "from-image"`, then OffscreenCanvas / canvas
`getImageData`). Ignore the alpha channel (use R, G, B as they are). All math
in float64 (JS numbers) on 0..255 values; only the final tensor is float32.

`round_half_up(x) = Math.floor(x + 0.5)` everywhere Python uses it.

### area_resize(src, sw, sh, dw, dh) -> float array
Separable box filter. Horizontal pass first, then vertical pass. For one axis
with source length `n` and destination length `m`, `s = n / m`; output index
`o` covers source interval `[o*s, (o+1)*s)`; source pixel `i` contributes
weight `overlap([i, i+1), [o*s, (o+1)*s)) / s` where only `i` in
`floor(o*s) .. min(ceil((o+1)*s), n) - 1` can overlap. Works for both
down- and upscaling.

### Fundus pipeline (size 384)
1. `L = max(W, H)`, `tw = max(1, round_half_up(W*256/L))`, `th = max(1, round_half_up(H*256/L))`.
   `thumb = area_resize(rgb, tw, th)`.
2. `m = max(R, G, B)` per thumb pixel. `p99 = sorted(m)[floor(0.99 * (n - 1))]`.
   `t = min(40, max(8, 0.1 * p99))`. `mask = m > t`.
3. Row `y` is inside if `count(mask[y, :]) > 0.05 * tw`; column `x` is inside if
   `count(mask[:, x]) > 0.05 * th`. `x0, x1` = first and last inside column,
   `y0, y1` = first and last inside row. If there are none, or
   `(x1 - x0 + 1) < 0.25 * tw` or `(y1 - y0 + 1) < 0.25 * th`, use the whole image.
4. Map to original pixels: `X0 = floor(x0*W/tw)`, `X1 = min(W, ceil((x1+1)*W/tw))`,
   `Y0 = floor(y0*H/th)`, `Y1 = min(H, ceil((y1+1)*H/th))` (compute `x0*W/tw`
   exactly in that order: multiply then divide).
5. Crop `[Y0:Y1, X0:X1]` (`cw = X1-X0`, `ch = Y1-Y0`), `S = max(cw, ch)`,
   `nw = max(1, round_half_up(cw*384/S))`, `nh = max(1, round_half_up(ch*384/S))`,
   `small = area_resize(crop, nw, nh)`; paste into a black 384x384 canvas at
   `ox = floor((384-nw)/2)`, `oy = floor((384-nh)/2)`.
6. Normalise.

### OCT pipeline (size 256)
`Y = 0.299 R + 0.587 G + 0.114 B` (float), `area_resize(Y, 256, 256)` (squash,
no crop, no aspect preservation), replicate to 3 channels, normalise.

### Gate pipeline (size 224)
`area_resize(rgb, 224, 224)` (squash), normalise.

### Normalise
`v = (x / 255 - mean[c]) / std[c]` with `mean = [0.485, 0.456, 0.406]`,
`std = [0.229, 0.224, 0.225]` (also in the manifest), NCHW float32.

## 3. Flow

1. User adds one or more images (drag and drop, file picker, paste, mobile camera).
2. Run the gate. `fundus`/`oct` with softmax >= `gate.min_confidence` selects
   the model automatically. Otherwise, or if the top label is `other`, show a
   warning ("This does not look like a retinal photo or OCT scan") and let the
   user choose the modality manually or cancel. The user can always override
   the auto-detected modality.
3. Run the selected model, compute probabilities, bands, CAMs, DR grade.
4. Show basic image quality hints computed from the canvas (e.g. very dark,
   very low contrast or blurry) as non-blocking warnings.

## 4. Manifest schema (abridged)

```json
{
  "schema": 1, "version": "2026.12.0", "stub": false, "author": "By Dr. Saad Islam",
  "normalization": { "mean": [..3], "std": [..3] },
  "gate": { "file": "gate-<sha8>.onnx", "bytes": 0, "size": 224, "pipeline": "gate",
            "input": "input", "output": "logits", "labels": ["fundus","oct","other"],
            "min_confidence": 0.6, "metrics": { "accuracy": 0.99 } },
  "models": {
    "fundus": { "file": "fundus-<sha8>.onnx", "bytes": 0, "size": 384, "pipeline": "fundus",
      "input": "input", "outputs": { "logits": "logits", "cam": "cam", "grade": "grade_logits" },
      "cam_size": 12,
      "tasks": [ { "key": "dr", "name": "Diabetic retinopathy", "description": "...",
        "experimental": false, "calibration": { "a": 1, "b": 0 },
        "thresholds": { "screen": 0.3, "high": 0.7 },
        "metrics": { "auc": 0.95, "auc_ci": [0.94, 0.96], "sensitivity": 0.9,
                     "specificity": 0.8, "n_pos": 100, "n_neg": 900,
                     "test_sets": ["Messidor-2"] } } ],
      "grade": { "labels": ["No DR", "..."], "metrics": { "qwk": 0.8, "test_sets": [] } },
      "overall": { "rule": "abnormal band, raised to likely when any condition is likely",
                   "test_sets": ["Messidor-2"],
                   "no_condition": { "n": 100, "low": 80, "possible": 11, "likely": 9, "low_with_borderline": 48 },
                   "condition": { "n": 200, "low": 26, "possible": 19, "likely": 155, "low_with_borderline": 18 },
                   "borderline_by_condition": { "dr": { "no_condition": { "n": 100, "low_with_borderline": 6 },
                                                        "condition": { "n": 150, "low_with_borderline": 4 } } },
                   "per_source": { "Messidor-2": { "no_condition": {}, "condition": {} } } },
      "datasets": [ { "name": "ODIR-5K", "license": "...", "url": "...", "images": 0, "use": "train/test" } ] },
    "oct": { "...": "same shape without grade" }
  },
  "samples": [ { "file": "samples/x.jpg", "modality": "fundus", "caption": "...", "credit": "..." } ]
}
```

Metrics may be `null` in the stub, and `overall` may be absent; the UI must
handle that ("pending").
