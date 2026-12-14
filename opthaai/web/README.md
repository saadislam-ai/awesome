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
`@fontsource-variable/literata` and `@fontsource-variable/atkinson-hyperlegible-next`,
bundled into `dist/assets` as `.woff2`; ONNX runtime in `public/ort/`), because the
site is served with `Cross-Origin-Embedder-Policy: require-corp`.

Design: ink on white, one 40rem reading column with a 16rem margin column for notes,
Literata for text and Atkinson Hyperlegible Next for numbers and controls (both SIL
Open Font License 1.1). Tokens, the type scale and the table and list styles are in
`src/index.css`; page structure primitives in `src/components/layout/` (Container,
PageIntro, Chapter, Noted) and `src/components/ui/` (Button, Callout, Table).
Brand images (favicons, icons, `og-image.jpg`) are rendered by
`node scripts/make-brand-assets.mjs` from `public/favicon.svg` and
`scripts/brand/og-image.html`.

## Develop

```bash
cd opthaai/web
npm install
npm run dev        # http://localhost:5173 (runs prepare-ort first)
```

| script | what it does |
|---|---|
| `npm run prepare-ort` | copies the onnxruntime-web `.wasm`/`.mjs` runtime into `public/ort/` (runs automatically before `dev` and `build`) |
| `npm run dev` | Vite dev server with the production headers from `public/.htaccess` except the CSP, which would break hot reload (COOP/COEP stay, so `crossOriginIsolated` is true) |
| `npm run build` | `tsc -b && vite build` into `dist/`, then `scripts/prerender-routes.mjs` writes one HTML file per route (`analyze.html`, `conditions.html` and so on, each with its own title, description, canonical URL and Open Graph tags from `src/components/seo/routeMeta.ts`) and a `404.html` marked `noindex` |
| `npm run preview` | serves `dist/` locally with exactly the production security headers, CSP included, read from `public/.htaccess` by `vite.config.ts` (through `scripts/htaccess.ts`) |
| `npm test` | vitest: preprocessing parity with the Python reference, plus unit tests (including a scan of every text file for em and en dashes) |
| `npm run typecheck` | TypeScript project check |
| `npm run smoke-ort` | loads the three ONNX models named by the manifest `file` field (onnxruntime-web in Node) and checks names and shapes against the manifest |
| `npm run test:models` | model output parity: TypeScript preprocessing plus onnxruntime-web against Python ONNX Runtime on the fixture images (see Testing) |
| `npm run e2e` | builds, then runs `tests/e2e.mjs`: Playwright + Chromium against `vite preview` (analyzer upload, gate override, results, heatmap, print, JSON, mobile; with trained models also every sample against the Python results, see Testing), after `tests/static-routes.mjs`. Needs the global `playwright` module |
| `npm run test:static` | checks the built per-route files, `404.html` and `dist/.htaccess` (same as `public/.htaccess`, exact header values, cache rule for every file, nothing that could cause an error 500), then serves `dist/` the way `.htaccess` tells the web server to (clean URLs, 301 for a trailing slash or `.html`, `404.html` with status 404, headers and cache rules) and loads the routes and an unknown path in Chromium. Fast and dependency free; run after `npm run build`; `STATIC_NO_BROWSER=1` skips the browser part |
| `npm run test:apache` | serves `dist/` with a real Apache 2.4 and the production `.htaccess`, configured like a cPanel server, and checks routes, redirects (https, www, `.html`, trailing slash), 404s, headers, file types, caching and gzip/Brotli, then again with each optional module missing (no error 500). `npm run test:apache -- --e2e` also runs the e2e suite against it over https. Skips with a message when Apache is not installed (`apt-get install apache2`) |
| `npm run package` | builds, checks `dist/` and writes `release/opthaai-site-<version>.zip` (the site at the root of the zip, `.htaccess` included) for cPanel File Manager; prints the size and the upload steps |
| `npm run deploy:rsync` | uploads `dist/` to ChemiCloud over SSH with rsync (see Deploy); refuses to run without its settings |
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
`version` and removes model files the manifest no longer references. Then build and
upload the site again (see Deploy). Because the names change whenever the weights change,
browsers (and a CDN such as Cloudflare, if one is used) can cache model files for good
while `manifest.json` is always revalidated. The contract is documented in `../MODEL_INTERFACE.md`.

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
  `SHOTS_DIR` (screenshots, default `shots/`, ignored by git), `E2E_BASE_URL` (test a site that is
  already running, for example a local Apache, instead of starting `vite preview`; `npm run test:apache -- --e2e`
  uses it). Example: `E2E_ONLY=samples E2E_MODELS_DIR=../some/models node tests/e2e.mjs`.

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

## Deploy (ChemiCloud)

opthaai.com is hosted on ChemiCloud reseller hosting: cPanel accounts managed in
WHM, served by LiteSpeed, which reads Apache `.htaccess` files. The site is
static. Everything the server needs is the contents of `dist/`, including
`dist/.htaccess` (copied from `public/.htaccess` by every build); there is no
Node.js, PHP or database on the server.

### Before launch (owner)

- Set `CONTACT_EMAIL` in `src/content/site.ts`: the Privacy page and the Disclaimer
  contact section depend on it. While it is `null`, `npm run build` prints a warning
  (`scripts/launch-check.mjs`; it never fails the build).
- Confirm that the dataset terms allow publishing models trained or tested on APTOS 2019
  and EyePACS (Kaggle competition data), the INFINITY collection (license not stated) and
  Messidor-2 (research license), or retrain without them.
- Check the analyzer by hand on iPhone/iPad Safari and Firefox: the model download (about
  50 MB), the analysis, printing while scrolled down, and the layout.
- For every update, upload the new files without deleting the old hashed files in
  `/assets` and `/ort` for a few days, then clean up; the site already detects an
  update and offers Reload (see Updates below).
- Consider whether local medical device rules apply (EU MDR, UK MHRA, US FDA), given
  per-person estimates with a referral urgency.
- The Privacy page says the site has no analytics and that ChemiCloud may keep standard
  access logs. cPanel can also make visitor statistics from those logs and archive them
  (cPanel > Metrics, for example AWStats and Raw Access). Turn off what you do not use,
  and keep the Privacy page in line with what is on.

### 1. Account and domain

In WHM, create a cPanel account for `opthaai.com` (Account Functions > Create a New
Account). Its document root is `public_html`. Or add `opthaai.com` to an existing
cPanel account under Domains > Create A New Domain; its document root is then the
folder shown next to it in cPanel > Domains. For uploads over SSH the account needs
shell access, which WHM sets in the account's package or in Modify an Account.

### 2. Build

```bash
cd opthaai/web
npm ci
npm run package
```

Node 22.18 or later (`engines` in `package.json`): `scripts/prerender-routes.mjs`
imports `src/components/seo/routeMeta.ts` directly, which relies on Node's built-in
TypeScript type stripping. `npm run package` runs the build, checks `dist/` (every
page, `.htaccess` equal to `public/.htaccess`, the runtime and every model the manifest
names) and writes `release/opthaai-site-<version>.zip` (about 40 MB) with the site at
the root of the zip. `release/` is ignored by git.

### 3. Upload

Any of the four ways below. None of them deletes files on the server.

**cPanel File Manager** (no tools needed):

1. Log in to cPanel and open Files > File Manager.
2. Settings (top right): tick "Show Hidden Files (dotfiles)", so you can see `.htaccess`.
3. Open the document root of opthaai.com.
4. Upload `release/opthaai-site-<version>.zip` and wait for 100%.
5. Back in the folder, select the zip, choose Extract and extract it into the same
   folder. Allow it to replace existing files.
6. Check that `index.html`, `.htaccess`, `assets/`, `models/` and `ort/` are directly in
   the document root (not inside a subfolder), then delete the zip.

ChemiCloud does not document a File Manager upload limit. If the zip does not
upload, use one of the ways below.

**SSH with rsync** (`npm run deploy:rsync`): ChemiCloud's SSH port is 1988 and logs in
with a key. In cPanel > Security > SSH Access > Manage SSH Keys, generate a key or
import your public key, then Authorize it. Check with
`ssh -p 1988 cpaneluser@server.example.com` (the server name is in ChemiCloud's welcome
email; compare the host key fingerprint the first time). Then:

```bash
npm run build
export CHEMICLOUD_SSH=cpaneluser@server.example.com
export CHEMICLOUD_PATH='~/public_html'
npm run deploy:rsync -- --dry-run     # lists what would be uploaded
npm run deploy:rsync
```

| variable | value |
|---|---|
| `CHEMICLOUD_SSH` | cPanel user and server, `user@host` (required) |
| `CHEMICLOUD_PATH` | the document root on the server, for example `~/public_html` (required; the home folder itself is refused) |
| `CHEMICLOUD_PORT` | SSH port, default 1988 |
| `CHEMICLOUD_SSH_KEY_FILE` | private key to use (optional; otherwise ssh's own keys and agent) |

`scripts/deploy-rsync.mjs` refuses to run when a setting is missing or `dist/` is
incomplete, stores nothing, and uploads in two passes: first everything except the
pages, `models/manifest.json` and `.htaccess` (the new hashed scripts, runtime and
models), then those, so a visitor never gets a page whose files are not there yet.
It never passes `--delete`. Folders get permission 755 and files 644. Extra
arguments go to rsync.

**SFTP with FileZilla**: host `sftp://server.example.com`, port 1988, your cPanel user
name and key. Turn on Server > Force showing hidden files, and upload the contents of
`dist/` (not the folder itself) into the document root: `assets/`, `ort/` and the
`.onnx` files of `models/` first, then the rest.

**FTPS, when the account has no SSH**: ChemiCloud's FTP is on port 21 and requires
TLS (FileZilla: protocol FTP, encryption "Require explicit FTP over TLS"; the same
upload order as above). From the command line, with `lftp`, which asks for the password
(never put it in the command, a script or a file):

```bash
lftp -u cpaneluser -e "set ftp:ssl-force true; set ftp:ssl-protect-data true; \
  mirror --reverse --only-newer --no-perms --exclude-glob *.html --exclude-glob .htaccess --exclude-glob manifest.json dist/ public_html/; \
  mirror --reverse --only-newer --no-perms --verbose=1 dist/ public_html/; bye" server.example.com
```

The paths are relative to the cPanel home folder; use the document root of
opthaai.com in place of `public_html/` if it is another folder. Keep certificate
checks on: if lftp reports a certificate problem, connect to the server's own host
name from the welcome email instead of opthaai.com.

**GitHub Actions** (optional): `.github/workflows/deploy-chemicloud.yml` at the root of
the repository runs only when started by hand (Actions > "Deploy opthaai.com to
ChemiCloud" > Run workflow, with a dry run option). It installs with `npm ci` on Node
22, runs `npm run typecheck`, `npm test`, `npm run build` and `npm run test:static`
(without the browser) in `opthaai/web`, then uploads with `npm run deploy:rsync`.
Set these repository secrets in Settings > Secrets and variables > Actions:

| secret | value |
|---|---|
| `CHEMICLOUD_SSH_KEY` | the private key of a key pair made only for this: `ssh-keygen -t ed25519 -f opthaai-deploy -C opthaai-deploy -N ""`. Import `opthaai-deploy.pub` in cPanel > SSH Access > Manage SSH Keys > Import Key and Authorize it; paste the whole of `opthaai-deploy` into the secret, then delete that file. To revoke, deauthorize or delete the key in cPanel |
| `CHEMICLOUD_KNOWN_HOSTS` | the server's host key line. After connecting once yourself with `ssh -p 1988 cpaneluser@server.example.com` and checking the fingerprint, print it with `ssh-keygen -F '[server.example.com]:1988' \| grep -v '^#'`. The workflow connects only to a server with that key |
| `CHEMICLOUD_HOST` | the server name, for example `server.example.com` |
| `CHEMICLOUD_USER` | the cPanel user name |
| `CHEMICLOUD_PORT` | `1988` (may be left unset) |
| `CHEMICLOUD_PATH` | the document root, for example `~/public_html` |

The workflow has no FTPS option; without SSH, upload with File Manager or FTPS.

### 4. Point opthaai.com at the account

At the domain registrar, either:

- set the domain's nameservers to the ones in ChemiCloud's welcome email (or your
  private nameservers set up in WHM); cPanel then manages the DNS zone, including
  `www`; or
- keep the current DNS and set an `A` record for `opthaai.com` and one for
  `www.opthaai.com` to the account's IP address (in the welcome email, and in WHM >
  List Accounts).

DNS changes can take a few hours to reach everyone.

### 5. HTTPS certificate (AutoSSL)

AutoSSL issues a free certificate for `opthaai.com` and `www.opthaai.com` once both
names point at the server. To start it at once: cPanel > Security > SSL/TLS Status >
Run AutoSSL (or WHM > Manage AutoSSL). `.htaccess` leaves `/.well-known/` alone, so
the certificate checks work over plain http. Until the certificate exists, the https
redirect leads to a browser certificate warning, so wait for it before announcing the
site.

- cPanel > Domains > "Force HTTPS Redirect" is optional: `.htaccess` already sends every
  visitor to `https://opthaai.com`, and both together are fine.
- With Cloudflare in front of the site, set SSL/TLS to "Full (strict)". "Flexible" makes
  Cloudflare fetch the site over http, the redirect sends it back to https, and
  browsers stop with "too many redirects".
- `Strict-Transport-Security` (HSTS) is in `.htaccess` but commented out. Turn it on
  only when https works for both names; browsers then refuse plain http for two years.

### 6. Check

```bash
curl -sI https://opthaai.com/analyze          # 200, Cross-Origin-Opener-Policy: same-origin,
                                              # Cross-Origin-Embedder-Policy: require-corp,
                                              # Content-Security-Policy, Cache-Control: no-cache
curl -sI http://www.opthaai.com/about         # one 301 to https://opthaai.com/about
curl -sI https://opthaai.com/analyze.html     # 301 to /analyze
curl -sI https://opthaai.com/no-such-page     # 404
curl -sI https://opthaai.com/ort/ort-wasm-simd-threaded.wasm   # application/wasm, one year
```

Then open https://opthaai.com/analyze and try a sample image; in the browser console,
`crossOriginIsolated` must be `true`. `.htaccess` is tested on Apache 2.4
(`npm run test:apache`); LiteSpeed Enterprise, which ChemiCloud runs, cannot be
installed here, so do these checks after the first upload. If the headers are missing,
check that `.htaccess` was uploaded (Show Hidden Files).

### Updates

Build and upload the new version over the old one. Do not delete anything at first:
old hashed files in `assets/` and `ort/` (and old content-hashed models) stay, so a tab
opened before the update keeps working. If such a tab needs a file that is gone, it is
told that the site was updated (it compares its own entry script with the current
start page) and asked to save or print its results and reload, instead of being sent to
check its connection. After a few days, clean up: delete the files in `assets/`, `ort/`
and `models/` that are not in the new `dist/`. Over SSH, this lists them (remove `-n`
to delete; it touches only those three folders):

```bash
for d in assets ort models; do
  rsync -rn --delete --itemize-changes -e "ssh -p 1988" dist/$d/ cpaneluser@server.example.com:public_html/$d/ | grep deleting
done
```

To go back to an older version, check out its commit, build and upload it the same way.

### How the server is set up (`public/.htaccess`)

- **Addresses**: every request goes to `https://opthaai.com` (http and `www` in one
  301). Each route is a file: `/analyze` is served from `analyze.html`;
  `/analyze/`, `/analyze.html` and `/index.html` redirect (301) to `/analyze` and `/`,
  keeping the query string. An unknown path gets `404.html` with status 404 (the React
  app still loads there and shows its "Page not found" page). Folders show no listing.
  A new route in `src/App.tsx` therefore needs an entry in
  `src/components/seo/routeMeta.ts`; the build fails if the two lists differ, and
  `tests/site-routes.test.ts` fails when a `<Route path>` is missing from `ROUTES`.
  File names are matched case sensitively, so `/Analyze` gets the 404 file with status
  404; the routes in `src/App.tsx` are case sensitive too (`caseSensitive`), so the app
  shows its "Page not found" page there, without a canonical URL, like any unknown
  address.
- **Headers on every response** (also on redirects and 404s): COOP `same-origin` and
  COEP `require-corp` (needed for multithreaded WASM), CORP `same-origin`, a
  Content-Security-Policy (`'self'`, `blob:`/`data:` images, `'wasm-unsafe-eval'`,
  `worker-src 'self' blob:`), `nosniff`, `Referrer-Policy`, `Permissions-Policy`
  (camera, microphone and geolocation off), `X-Frame-Options: DENY`.
- **File types**: `.mjs` as JavaScript, `.wasm` as `application/wasm`, `.onnx` as
  `application/octet-stream`, `.webmanifest` as `application/manifest+json`.
- **Compression**: gzip or Brotli for HTML, CSS, JavaScript, JSON, SVG and the
  WebAssembly runtime, not for the `.onnx` models. Each block that needs an Apache
  module is inside `<IfModule>`, so a missing module cannot cause an error 500;
  `npm run test:apache` serves the site with each module left out to check that.
- **Caching**:
  - `/assets/*` and `/ort/*`: one year, immutable (the runtime URLs carry the onnxruntime-web version as a query string);
  - the pages (every `.html` file, so `/`, `/analyze` and the 404 page): `no-cache`;
  - `/models/manifest.json`: `no-cache` (always revalidated, so an update is picked up at once);
  - content-hashed model files (`/models/<name>-<8 hex>.onnx`): one year, immutable. The page loads
    them by the manifest `file` field without a query string, so an unchanged model stays cached across updates;
  - any other name under `/models/` (for example the demo stub `gate.onnx`): five minutes, `must-revalidate`
    (the page adds `?v=<manifest version>` to these names);
  - `/samples/*`: five minutes, `must-revalidate` (sample images keep their names when replaced);
  - other files at the top level (icons, `robots.txt`, `sitemap.xml`): `max-age=0, must-revalidate`.

  A missing file is answered with the 404 page and `no-cache`, so a browser never keeps
  a 404 for a hashed name.

`vite preview` reads the site-wide headers of `public/.htaccess`, so the e2e suite runs
under the production CSP. `vite preview` serves `/analyze` from `analyze.html` too, but
answers an unknown path with `index.html` and status 200; `npm run test:static` and
`npm run test:apache` check the 404 behaviour instead.

Another web server works if it sends the same headers and serves the same addresses;
without COOP/COEP the site still works, single threaded.

---

OpthaAI, by Dr. Saad Islam.
