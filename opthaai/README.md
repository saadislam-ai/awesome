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
| [`web/`](web/) | The website: Vite + React + TypeScript + Tailwind, on-device inference in a Web Worker. Deploy to Vercel with the project root set to `opthaai/web`. |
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
- [ ] **Vercel Skew Protection.** Consider turning it on, so tabs opened before a
  deploy keep loading the files of their own version (see `web/README.md`,
  Deploy).
- [ ] **Medical device rules.** The site gives per-person estimates with a
  referral urgency ("See a doctor today or tomorrow"). Consider, with advice,
  whether medical device rules apply where it is offered (EU MDR, UK MHRA,
  US FDA), even though it is labelled an educational screening aid.

## Deploying to opthaai.com (Vercel)

1. Import the repository in Vercel and set **Root Directory** to `opthaai/web`
   (framework preset: Vite; build command and output directory come from
   `web/vercel.json`).
2. Add the domains `opthaai.com` and `www.opthaai.com` to the project.
3. At the domain registrar, point the apex `A` record to `76.76.21.21` and
   `www` `CNAME` to `cname.vercel-dns.com` (or use Vercel nameservers).

`web/vercel.json` sets the cross-origin isolation headers (COOP/COEP) that let
the WebAssembly runtime use multiple threads, a strict Content-Security-Policy
and caching rules for the models.
