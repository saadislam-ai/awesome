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
