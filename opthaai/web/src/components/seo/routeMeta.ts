/**
 * Title and description of every page of the site, in one place:
 *  - the pages set them in the browser (usePageMeta, lib/usePageMeta.ts);
 *  - scripts/prerender-routes.mjs writes them into the per-route HTML files
 *    after the build (dist/analyze.html and so on), so search engines and link
 *    previews that do not run JavaScript see the right title, description,
 *    canonical URL and Open Graph / Twitter tags for each page;
 *  - tests check that every route of src/App.tsx has an entry.
 *
 * Plain data with no imports, so Node can load this file directly at build
 * time (TypeScript type stripping). Keep it free of enums, namespaces and
 * other syntax that needs compiling.
 *
 * By Dr. Saad Islam
 */

export const SITE_NAME = 'OpthaAI'
export const SITE_URL = 'https://opthaai.com'

/** Full title of the home page (other pages use "<title> | OpthaAI"). */
export const HOME_TITLE = 'OpthaAI: free AI eye screening for fundus and OCT images'

export const DEFAULT_DESCRIPTION =
  'Free AI eye screening aid: upload a retinal fundus photo or OCT scan and get AI estimates for diabetic retinopathy, glaucoma, AMD and more. Images are analyzed on your device. Not a diagnosis. By Dr. Saad Islam.'

export interface PageMeta {
  /** Page title without the site name. Omit for the home page. */
  title?: string
  /** Meta description (about 150 characters). */
  description?: string
}

/**
 * Meta data of each route (keys are the paths of ROUTES in src/App.tsx).
 * Pages that set their own strings must use these same values
 * (tests/site-routes.test.ts checks it).
 */
export const ROUTE_META = {
  '/': {
    description: DEFAULT_DESCRIPTION,
  },
  '/analyze': {
    title: 'Analyze an eye image',
    description:
      'Upload a retinal fundus photo or OCT scan and get AI estimates for common eye conditions, computed privately on your device. Not a diagnosis.',
  },
  '/how-it-works': {
    title: 'How it works',
    description:
      'How OpthaAI analyzes retinal fundus photos and OCT scans in your browser: image type check, preprocessing, EfficientNet models, calibrated probabilities, risk bands and heatmaps.',
  },
  '/models': {
    title: 'Models and accuracy',
    description:
      'OpthaAI model card: test results for each condition (AUC, sensitivity, specificity, results per dataset), how the percentages and cut-offs were set, datasets, file sizes and known limitations of the fundus and OCT models.',
  },
  '/conditions': {
    title: 'Eye conditions guide',
    description:
      'Plain-language guide to the eye conditions OpthaAI screens for: diabetic retinopathy, glaucoma, AMD, cataract, macular edema and more. Symptoms, risk factors, treatment and urgency.',
  },
  '/privacy': {
    title: 'Privacy',
    description:
      'OpthaAI analyzes your eye images on your own device. Images are never uploaded, stored or shared. No cookies, no accounts, no analytics.',
  },
  '/disclaimer': {
    title: 'Terms and medical disclaimer',
    description:
      'Terms of use and medical disclaimer for OpthaAI: an educational screening aid for retinal images, not a medical device and not a diagnosis.',
  },
  '/about': {
    title: 'About',
    description:
      'About OpthaAI, a free in-browser AI screening aid for retinal fundus photos and OCT scans, created by Dr. Saad Islam. Mission, data sources and open source credits.',
  },
} as const satisfies Record<string, PageMeta & { description: string }>

export type RoutePath = keyof typeof ROUTE_META

/** Meta data of the 404 page (also written to dist/404.html, marked noindex). */
export const NOT_FOUND_META = {
  title: 'Page not found',
  description: 'This page does not exist on OpthaAI.',
} as const satisfies PageMeta

/** Builds the full document title. */
export function pageTitle(title?: string): string {
  return title ? `${title} | ${SITE_NAME}` : HOME_TITLE
}

/** Absolute canonical URL of a path: no trailing slash except for the root. */
export function canonicalUrl(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '')
  return `${SITE_URL}${clean || '/'}`
}

/**
 * The canonical URL for the address in the browser, or null when it is not
 * one of the site's pages (the 404 page has none, like dist/404.html). A
 * variant of a page's address (other letter case, trailing slash) gets that
 * page's own canonical URL: the router ignores case, so /Analyze shows the
 * Analyze page, but only /analyze is indexed.
 */
export function canonicalFor(pathname: string): string | null {
  const clean = (pathname.replace(/\/+$/, '') || '/').toLowerCase()
  const route = Object.keys(ROUTE_META).find((r) => r.toLowerCase() === clean)
  return route ? canonicalUrl(route) : null
}
