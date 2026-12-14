/**
 * Upload the built site to ChemiCloud over SSH with rsync:
 *
 *   npm run build
 *   CHEMICLOUD_SSH=user@server.example.com CHEMICLOUD_PATH='~/public_html' npm run deploy:rsync
 *
 * Environment (nothing is stored anywhere; use your own SSH key or ssh-agent):
 *   CHEMICLOUD_SSH           cPanel user and server, user@host (required)
 *   CHEMICLOUD_PATH          document root of opthaai.com on the server, for
 *                            example ~/public_html (required)
 *   CHEMICLOUD_PORT          SSH port (default 1988, ChemiCloud's SSH port)
 *   CHEMICLOUD_SSH_KEY_FILE  private key to use (optional; default: ssh's own keys and agent)
 *
 * Extra arguments go to rsync, for example `npm run deploy:rsync -- --dry-run`.
 *
 * Two passes, so a visitor never gets a page whose files are not there yet:
 * first everything except the pages, models/manifest.json and .htaccess (new
 * hashed scripts, the runtime and models), then the rest. Nothing is deleted
 * on the server (no --delete): tabs opened before the update keep loading
 * their old hashed files from assets/ and ort/. Remove old files by hand a few
 * days later.
 *
 * By Dr. Saad Islam
 */
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkDist } from './package-site.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

function fail(message) {
  console.error(`deploy-rsync: ${message}`)
  process.exit(1)
}

/** Checks the settings; returns the rsync target and the ssh command. */
export function deploySettings(env) {
  const target = (env.CHEMICLOUD_SSH ?? '').trim()
  const path = (env.CHEMICLOUD_PATH ?? '').trim().replace(/\/+$/, '')
  const port = (env.CHEMICLOUD_PORT ?? '').trim() || '1988'
  const keyFile = (env.CHEMICLOUD_SSH_KEY_FILE ?? '').trim()
  const problems = []
  if (!target) problems.push('CHEMICLOUD_SSH is not set (cPanel user and server, like user@server.example.com)')
  else if (!/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/.test(target)) problems.push(`CHEMICLOUD_SSH must look like user@host (got "${target}")`)
  if (!path) problems.push("CHEMICLOUD_PATH is not set (the document root of opthaai.com, like '~/public_html')")
  else if (['~', '/', '/home', '~/home'].includes(path) || /^\/home\/[^/]+$/.test(path)) {
    problems.push(`CHEMICLOUD_PATH must be the document root, not the home folder itself (got "${path}")`)
  } else if (!/^~?[A-Za-z0-9._/-]+$/.test(path)) problems.push(`CHEMICLOUD_PATH may contain only letters, digits and . _ / - after an optional ~ (got "${path}")`)
  if (!/^\d{1,5}$/.test(port)) problems.push(`CHEMICLOUD_PORT must be a number (got "${port}")`)
  const ssh = ['ssh', '-p', port]
  if (keyFile) ssh.push('-i', keyFile, '-o', 'IdentitiesOnly=yes')
  return { problems, target, path, port, ssh: ssh.join(' ') }
}

function main() {
  const settings = deploySettings(process.env)
  if (settings.problems.length > 0) {
    fail(`refusing to upload:\n  ${settings.problems.join('\n  ')}\nSee README.md (Deploy) for the settings.`)
  }
  const dist = join(root, 'dist')
  const problems = checkDist(dist)
  if (problems.length > 0) fail(`dist/ is not ready to upload:\n  ${problems.join('\n  ')}`)
  const which = spawnSync('rsync', ['--version'], { encoding: 'utf8' })
  if (which.error || which.status !== 0) fail('rsync is not installed on this computer')

  const extra = process.argv.slice(2)
  const dest = `${settings.target}:${settings.path}/`
  const common = ['-rtz', '--chmod=D755,F644', '-e', settings.ssh, ...extra]
  const passes = [
    ['files the pages need (assets, runtime, models)', [...common, '--exclude=*.html', '--exclude=/models/manifest.json', '--exclude=/.htaccess', `${dist}/`, dest]],
    ['pages, model manifest and .htaccess', [...common, '-v', `${dist}/`, dest]],
  ]
  for (const [what, args] of passes) {
    console.log(`\ndeploy-rsync: uploading ${what} to ${dest} (port ${settings.port})`)
    const r = spawnSync('rsync', args, { stdio: 'inherit' })
    if (r.status !== 0) fail(`rsync failed (exit code ${r.status ?? r.signal}); nothing was deleted on the server`)
  }
  console.log('\ndeploy-rsync: done. Open https://opthaai.com/analyze and try a sample image.')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
