# OpthaAI (opthaai.com)

By Dr. Saad Islam

OpthaAI is a free website where anyone can upload a retinal fundus photograph
or an OCT B-scan and get AI estimates (a percentage and a Low, Possible or
Likely band, not the chance of having the disease) for common eye conditions:
diabetic retinopathy, glaucoma, age-related macular degeneration, cataract,
pathologic myopia, diabetic macular edema, choroidal neovascularization,
drusen and more. The neural networks run entirely in the browser
(onnxruntime-web, WebAssembly), so images never leave the user's device.

OpthaAI is an educational screening aid. It is not a medical device and does
not provide a diagnosis.

## Layout

| folder | what |
|---|---|
| [`web/`](web/) | The website: Vite + React + TypeScript + Tailwind, on-device inference in a Web Worker. Built into static files and hosted on ChemiCloud (cPanel), see below. |
| [`training/`](training/) | Reproducible PyTorch pipeline that downloads the public datasets, harmonises labels, trains, calibrates, evaluates and exports the ONNX models and `manifest.json`. |
| [`MODEL_INTERFACE.md`](MODEL_INTERFACE.md) | Contract between the models and the website: tensors, preprocessing, calibration, risk bands, heatmaps. |

## Quick start

```bash
cd web
npm ci
npm run dev        # http://localhost:5173
npm test           # unit tests, including Python/TypeScript preprocessing parity
npm run e2e        # Playwright end-to-end test against a production build
```

## Before launch (owner)

Things only the site owner can settle before opthaai.com goes public:

- [ ] **Contact address.** Set `CONTACT_EMAIL` in
  [`web/src/content/site.ts`](web/src/content/site.ts). The Privacy page and the
  contact section of the Disclaimer depend on it (until then they say that no
  contact address is available yet). `npm run build` prints a warning while it
  is `null`.
- [ ] **Dataset terms.** Confirm that the terms allow publishing models trained
  or tested on APTOS 2019 and EyePACS (Kaggle competition data), the INFINITY
  collection (Hugging Face `Peacein/color-fundus-eye`, license not stated) and
  Messidor-2 (ADCIS research license, used for external testing only), or
  retrain and re-evaluate without them (see [`training/`](training/)).
- [ ] **Real devices.** Check the analyzer by hand on iPhone and iPad Safari and
  on Firefox: the first model download (about 50 MB), the analysis itself,
  printing a report while scrolled down the page, and the layout.
- [ ] **Updates.** For every new version, upload the new files
  without deleting the old hashed files in `/assets` and `/ort` for a few days,
  then clean up. Tabs opened before the update keep working meanwhile; the site
  already detects an update and offers Reload (see `web/README.md`, Deploy).
- [ ] **Medical device rules.** The site gives per-person estimates with a
  referral urgency ("See a doctor today or tomorrow"). Consider, with advice,
  whether medical device rules apply where it is offered (EU MDR, UK MHRA,
  US FDA), even though it is labelled an educational screening aid.

## Deploying to opthaai.com (ChemiCloud)

The site is a folder of static files (`web/dist/`) with an Apache-style
[`web/public/.htaccess`](web/public/.htaccess) that ChemiCloud's LiteSpeed web
server reads. The full guide, with SSH, FTPS and GitHub Actions options, is in
[`web/README.md`](web/README.md), Deploy.

1. Build the upload package: `cd web && npm ci && npm run package`. It writes
   `web/release/opthaai-site-<version>.zip` with the site at the root of the zip,
   `.htaccess` included.
2. In WHM, create a cPanel account for `opthaai.com` (or, in an existing cPanel
   account, add it under Domains > Create A New Domain).
3. In cPanel > File Manager, turn on "Show Hidden Files", open the domain's
   document root (`public_html` for the main domain of the account), upload the
   zip, Extract it there and delete the zip. With SSH, `npm run deploy:rsync`
   does the same.
4. Point the domain at the account: at the registrar, either set the
   nameservers ChemiCloud gave you (or your private nameservers), or set an `A`
   record for `opthaai.com` and for `www` to the account's IP address.
5. Once DNS points at the server, AutoSSL issues the certificate (cPanel >
   SSL/TLS Status > Run AutoSSL to start it at once). `.htaccess` then sends
   every visitor to `https://opthaai.com`.

`web/public/.htaccess` sets the cross-origin isolation headers (COOP/COEP) that
let the WebAssembly runtime use multiple threads, a strict
Content-Security-Policy, clean page addresses, the 404 page and caching rules for
the models.
