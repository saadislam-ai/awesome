/**
 * Owner reminders, printed at the end of `npm run build` (after the route
 * files are written). They never fail the build: the site works without
 * them, but they should be settled before the public launch (README.md,
 * "Before launch (owner)").
 *
 * Today: CONTACT_EMAIL in src/content/site.ts is null, so the Privacy page and
 * the contact section of the Disclaimer say that no contact address is
 * available yet.
 *
 *   node scripts/launch-check.mjs
 *
 * site.ts is plain data, loaded here with Node's TypeScript type stripping
 * (like scripts/prerender-routes.mjs loads routeMeta.ts).
 *
 * By Dr. Saad Islam
 */
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

/** The reminders for the site content `site` (the exports of src/content/site.ts); empty when nothing is left. */
export function launchWarnings(site) {
  const warnings = []
  if (typeof site.CONTACT_EMAIL !== 'string' || site.CONTACT_EMAIL.trim() === '') {
    warnings.push(
      'CONTACT_EMAIL is not set in src/content/site.ts, so the Privacy page and the Disclaimer contact section have no contact address. Set it before launch (README.md, "Before launch (owner)").',
    )
  }
  return warnings
}

/** Loads src/content/site.ts and returns its reminders. */
export async function checkLaunch() {
  const site = await import(pathToFileURL(join(root, 'src', 'content', 'site.ts')).href)
  return launchWarnings(site)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkLaunch().then(
    (warnings) => {
      for (const w of warnings) console.warn(`launch-check: warning: ${w}`)
    },
    (e) => {
      // A reminder must never fail the build.
      console.warn(`launch-check: warning: could not read src/content/site.ts (${e instanceof Error ? e.message : e})`)
    },
  )
}
