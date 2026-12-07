# OpthaAI website (opthaai.com)

By Dr. Saad Islam

OpthaAI is a free website where anyone can upload a retinal fundus photograph or an
OCT B-scan and get AI estimates (a percentage and a Low, Possible or Likely band, not
the chance of having the disease) for eye diseases (diabetic retinopathy, glaucoma,
AMD, cataract, myopia, DME, CNV, drusen and more). All AI inference runs in
the browser with onnxruntime-web inside a Web Worker: **images never leave the user's
device**.

> OpthaAI is an educational screening aid, not a medical device and not a diagnosis.
> Results can be wrong. Always consult a qualified eye care professional. Anyone with
> sudden vision loss, flashes, new floaters, a curtain over their vision or eye pain
> must seek emergency care immediately.

## Stack

Vite, React 19, TypeScript (strict), Tailwind CSS v4 (`@tailwindcss/vite`),
react-router-dom, onnxruntime-web (WASM execution provider, multithreaded when the page
is cross-origin isolated), vitest. Everything is self-hosted (fonts via
`@fontsource-variable/inter`, ONNX runtime in `public/ort/`), because the site is
served with `Cross-Origin-Embedder-Policy: require-corp`.

## Develop

```bash
cd opthaai/web
npm install
npm run dev        # http://localhost:5173 (runs prepare-ort first)
```

| script | what it does |
|---|---|
| `npm run prepare-ort` | copies the onnxruntime-web `.wasm`/`.mjs` runtime into `public/ort/` (runs automatically before `dev` and `build`) |
| `npm run dev` | Vite dev server with the production headers from `vercel.json` except the CSP, which would break hot reload (COOP/COEP stay, so `crossOriginIsolated` is true) |
| `npm run build` | `tsc -b && vite build` into `dist/`, then `scripts/prerender-routes.mjs` writes one HTML file per route (`analyze.html`, `conditions.html` and so on, each with its own title, description, canonical URL and Open Graph tags from `src/components/seo/routeMeta.ts`) and a `404.html` marked `noindex` |
| `npm run preview` | serves `dist/` locally with exactly the production security headers, CSP included, read from `vercel.json` by `vite.config.ts` |
| `npm test` | vitest: preprocessing parity with the Python reference, plus unit tests (including a scan of every text file for em and en dashes) |
| `npm run typecheck` | TypeScript project check |
| `npm run smoke-ort` | loads the three ONNX models named by the manifest `file` field (onnxruntime-web in Node) and checks names and shapes against the manifest |
| `npm run test:models` | model output parity: TypeScript preprocessing plus onnxruntime-web against Python ONNX Runtime on the fixture images (see Testing) |
| `npm run e2e` | builds, then runs `tests/e2e.mjs`: Playwright + Chromium against `vite preview` (analyzer upload, gate override, results, heatmap, print, JSON, mobile; with trained models also every sample against the Python results, see Testing), after `tests/static-routes.mjs`. Needs the global `playwright` module |
| `npm run test:static` | checks the built per-route files and `404.html`, then serves `dist/` the way Vercel does with `vercel.json` (clean URLs, 308 for a trailing slash or `.html`, `404.html` with status 404, the header rules) and loads the routes and an unknown path in Chromium. Run after `npm run build`; `STATIC_NO_BROWSER=1` skips the browser part |
| `node scripts/make-brand-assets.mjs` | re-renders `public/og-image.jpg` (1200x630 JPEG, from `scripts/brand/og-image.html`), the PNG app icons and `favicon.ico` with Playwright; run it after changing the logo or the template |

Dash check from the command line: `LC_ALL=C.UTF-8 grep -rnIP "\x{2014}|\x{2013}" . --exclude-dir=node_modules --exclude-dir=dist`.
It needs a UTF-8 locale (in the POSIX locale grep rejects the pattern and prints nothing), and `-I`
skips the binary model weights, whose random bytes can contain the same byte sequences.

## Models and manifest

`public/models/` holds the three ONNX models (gate, fundus, OCT) and `manifest.json`. The
manifest is the single source of truth for files, sizes, task lists, names,
descriptions, calibration, thresholds, validation metrics, datasets and sample images.
The UI is fully data driven by it; nothing about tasks or metrics is hard coded.
Metrics that are `null` are displayed as "pending". While `manifest.stub` is `true`
(random-weight stub models) a "Demo models: predictions are random" banner is shown.

To install trained models, run `training/make_manifest.py`: it copies each model under a
content-hashed name (for example `fundus-1a2b3c4d.onnx`), writes the manifest with a new
`version` and removes model files the manifest no longer references. Then redeploy.
Because the names change whenever the weights change, browsers and the CDN can cache
model files for good while `manifest.json` is always revalidated. The contract is documented in `../MODEL_INTERFACE.md`.

Preprocessing (`src/lib/preprocess.ts`) is an exact port of
`../training/preprocess.py`. `tests/preprocess.test.ts` checks it against
`tests/fixtures/expected.json` (generated by `training/make_parity_fixtures.py`) within
1e-4. Regenerate the fixtures whenever the Python preprocessing changes.

## Testing

`npm test` (vitest) and `npm run typecheck` need nothing but `npm install`. The
model checks below also work with the demo stub models, but the two comparisons
with the training code (model outputs and sample results) print `SKIPPED` and
pass while `manifest.stub` is `true`. With trained models they fail when their
fixture files are missing or were made for other models, so a forgotten
regeneration cannot pass unnoticed (`npm run test:models -- --allow-stale` and
`E2E_ALLOW_STALE=1` turn that into `SKIPPED` on purpose):

| command | checks |
|---|---|
| `npm run smoke-ort` | every model named by the manifest loads, has the input and output names and shapes the manifest promises and gives finite outputs |
| `npm run test:models` | for every fixture in `tests/fixtures/expected.json` that has Python model outputs, runs `src/lib/preprocess.ts` and onnxruntime-web (Node WebAssembly build, the browser's engine) for each model and compares every output value (gate logits, fundus logits and DR grade logits, OCT logits; not the heatmaps) within `output_tolerance` (2e-3, absolute). Prints the largest difference per model and in calibrated probability. Fails on any value that is not a finite number, and when `expected.json` has no outputs (unless `--allow-stale`) |
| `npm run e2e` | the whole site in Chromium; with trained models and a `tests/fixtures/sample-expectations.json` for the same manifest `version`, also loads every manifest sample with the sample buttons on `/analyze` and checks the detected image type, the band of every condition, the overall band and the "Any abnormality" band against Python, and the JSON report's probabilities within 0.01; the test-only photos of `tests/fixtures/extra-samples.json` are uploaded and checked the same way, plus the urgency of their next step and the top of the card (a finding more urgent than the band advice is named there with that next step, on a Low, a Possible and a Likely card). A probability within 0.01 of a threshold may show either neighbouring band. With trained models a missing file, or one for another manifest `version` or other model files, fails (unless `E2E_ALLOW_STALE=1`) |

After installing new models with `training/make_manifest.py`, regenerate both
fixture files from the same ONNX export, then run the checks:

```bash
cd opthaai/training
python make_parity_fixtures.py --models onnx ../web/tests/fixtures \
  ../web/public/samples/fundus_idrid_test39_grade2.jpg ../web/public/samples/oct_kermany_test250_DME.jpg
python make_sample_expectations.py ../web     # writes ../web/tests/fixtures/sample-expectations.json
cd ../web
npm run smoke-ort && npm run test:models && npm run e2e
```

`make_parity_fixtures.py --models` reads the unhashed export (`gate.onnx`,
`fundus.onnx`, `oct.onnx`), so pass the folder the manifest's hashed copies were
made from. `make_sample_expectations.py` reads the manifest and its hashed models
from `public/models/`, decodes the samples with `training/preprocess.py` and
records the manifest version and model files; after a new manifest the e2e test
fails until the file is regenerated.

Options for trying models before they are installed in `public/models/`:

- `npm run smoke-ort -- --models DIR` and `npm run test:models -- --models DIR [--fixtures DIR]`
  read the manifest and models (and `expected.json` with its PNG images) from other folders.
- `tests/e2e.mjs` serves a private copy of `dist/`, so models copied into `dist/models/` are
  tested too. Environment variables: `E2E_MODELS_DIR` (a folder with a `manifest.json` and its
  model files, served instead of the built ones), `E2E_EXPECTATIONS` (another
  sample expectations file), `E2E_ONLY=samples` (only the sample comparison, a few seconds),
  `E2E_ALLOW_STALE=1` (skip the sample comparison when its file is missing or for other models),
  `SHOTS_DIR` (screenshots). Example: `E2E_ONLY=samples E2E_MODELS_DIR=../some/models node tests/e2e.mjs`.

## Code map

```
src/
  App.tsx                 routes: / /analyze /how-it-works /models /conditions /privacy /disclaimer /about, 404, /index.html redirect; Home is in the main bundle, every other page is a lazy chunk
  pages/                  one file per route
  content/                page copy: conditions guide (conditions.ts, keyed by manifest task key), FAQ, citations, credits
  components/content/     content helpers: manifest-driven condition lists, model card readers, stat tile, external link
  components/seo/         routeMeta.ts: title and description of every route (used by the pages and by scripts/prerender-routes.mjs); RouteMeta: canonical URL and og:url per route
  components/ui/          Button, Card, Badge, Callout, ProgressBar, SegmentedControl, Tabs, Disclosure, Spinner, RiskBadge, icons
  components/layout/      Layout, Header, Footer, StubBanner, Logo, Container/PageHeader/Section, nav, PageOutlet (Suspense and error boundary for lazy pages, inside the Layout)
  components/common/      SafetyNotices (emergency, disclaimer, on-device note, byline)
  lib/manifest.ts         manifest types, loader, ManifestProvider/useManifest, formatting helpers
  lib/preprocess.ts       exact TypeScript port of training/preprocess.py (pure, no DOM)
  lib/math.ts             sigmoid, softmax, calibration, risk bands
  lib/quality.ts          image quality hints (dark, low contrast, blurry, small field of view)
  lib/cam.ts              heatmap rendering (min-max, bilinear, turbo colormap)
  lib/results.ts          headline finding and summary rules (overall band: the any-abnormality band, raised to Likely when any condition is Likely; Possible conditions are borderline findings)
  lib/decode.ts           image decoding, run in the inference worker: createImageBitmap, full-resolution tiled canvas reads up to 64 MiP (browser pre-shrink only above that), raw RGB of transparent pixels via WebGL, error reasons
  lib/support.ts          browser support check (WebAssembly SIMD, workers, image decoding) and engine error classes
  lib/runtime.ts          size and file name of the onnxruntime WebAssembly runtime (injected by vite.config.ts)
  lib/scroll.ts           scrolling to #fragment targets and new result cards once they render
  lib/inference.ts        promise API around the worker (getInferenceClient); decode() hands the File to the worker, with a page fallback
  lib/inference.worker.ts onnxruntime-web worker: image decoding, lazy model and runtime download with progress, preprocessing, inference
  lib/model-files.ts      model URLs from the manifest `file` field (content-hashed names, ?v= only for unhashed ones)
  lib/lazyPage.ts         React.lazy with preload() and a one-time reload when a chunk of an older deploy is gone
  features/analyzer/      analyzer UI: in-memory store (queue, gate, override), drop zone, samples, result cards, heatmap viewer, report
```

## Deploy (Vercel)

### Before launch (owner)

- Set `CONTACT_EMAIL` in `src/content/site.ts`: the Privacy page and the Disclaimer
  contact section depend on it. While it is `null`, `npm run build` prints a warning
  (`scripts/launch-check.mjs`; it never fails the build).
- Confirm that the dataset terms allow publishing models trained or tested on APTOS 2019
  and EyePACS (Kaggle competition data), the INFINITY collection (license not stated) and
  Messidor-2 (research license), or retrain without them.
- Check the analyzer by hand on iPhone/iPad Safari and Firefox: the model download (about
  50 MB), the analysis, printing while scrolled down, and the layout.
- Consider Vercel Skew Protection (see the caching notes below).
- Consider whether local medical device rules apply (EU MDR, UK MHRA, US FDA), given
  per-person estimates with a referral urgency.

### Steps

1. Import the Git repository in Vercel.
2. Set **Root Directory** to `opthaai/web`. Framework preset: Vite. Build command
   `npm run build`, output directory `dist` (both also set in `vercel.json`).
   The build needs Node 22.18 or later (`engines` in `package.json`, which Vercel
   follows): `scripts/prerender-routes.mjs` imports `src/components/seo/routeMeta.ts`
   directly, which relies on Node's built-in TypeScript type stripping.
3. Add the domain `opthaai.com` (and `www.opthaai.com` redirecting to it).

`vercel.json` turns on `cleanUrls` (with `trailingSlash: false`) and has no
rewrite: `/analyze` is served from `analyze.html`, `/analyze/` and `/analyze.html`
redirect to `/analyze` (308), and an unknown path gets `404.html` with status 404
(the React app still loads there and shows its "Page not found" page). A new route
in `src/App.tsx` therefore needs an entry in `src/components/seo/routeMeta.ts`;
the build fails if the two lists differ, and `tests/site-routes.test.ts` fails when a
`<Route path>` is missing from `ROUTES`. File names are matched case
sensitively, so `/Analyze` gets the 404 file with status 404; the routes in
`src/App.tsx` are case sensitive too (`caseSensitive`), so the app shows its "Page
not found" page there, without a canonical URL, like any unknown address. The headers:
COOP `same-origin` and COEP `require-corp` (needed for multithreaded WASM), a
Content-Security-Policy (`'self'`, `blob:`/`data:` images, `'wasm-unsafe-eval'`,
`worker-src 'self' blob:`), `nosniff`, `Referrer-Policy`, `Permissions-Policy`
(camera, microphone and geolocation off), `X-Frame-Options: DENY`, and caching:

- `/assets/*` and `/ort/*`: one year, immutable (the runtime URLs carry the onnxruntime-web version as a query string);
- the pages (`/`, `/analyze`, any path without a file extension, and every `.html` file): `no-cache`;
- `/models/manifest.json`: `no-cache` (always revalidated, so a deploy is picked up at once);
- content-hashed model files (`/models/<name>-<8 hex>.onnx`): one year, immutable. The page loads
  them by the manifest `file` field without a query string, so an unchanged model stays cached across deploys;
- any other name under `/models/` (for example the demo stub `gate.onnx`): five minutes, `must-revalidate`
  (the page adds `?v=<manifest version>` to these names);
- `/samples/*`: five minutes, `must-revalidate` (sample images keep their names when replaced).

Header rules apply whatever the status, so a 404 under `/assets/`, `/ort/` or for a
hashed model name is sent with the one-year immutable cache too. A tab opened before a
deploy asks for the old chunk and model names; after an Instant Rollback to a deployment
that has them, that browser may keep the cached 404 until its cache is cleared. Vercel Skew
Protection avoids this. Such a tab is told that the site was updated (it compares its own
entry script with the current start page) and asked to save or print its results and
reload, instead of being sent to check its connection.

`vite preview` reads the site-wide header rule of `vercel.json`, so the e2e suite runs under the production CSP.
`vite preview` serves `/analyze` from `analyze.html` too, but answers an unknown path with
`index.html` and status 200; `npm run test:static` checks the 404 behaviour instead.

Any static host works if it sends the same headers; without COOP/COEP the site still
works, single threaded.

---

OpthaAI, by Dr. Saad Islam.
