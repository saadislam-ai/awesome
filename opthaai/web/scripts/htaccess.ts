/**
 * Reads public/.htaccess, the web server rules of the production host
 * (ChemiCloud: cPanel with LiteSpeed, which reads Apache .htaccess files),
 * so that every other place that needs the production headers or cache
 * rules takes them from that one file:
 * - vite.config.ts: `vite preview` and `vite dev` send the same security
 *   headers as production;
 * - tests/static-routes.mjs and tests/hosting.test.ts: the cache classes and
 *   headers a request gets;
 * - tests/apache-check.mjs: what a real Apache server must answer.
 *
 * Only the forms this site's .htaccess uses are understood:
 *   Header always set Name "value"                 (sent on every response)
 *   Header set Cache-Control "value" env=VAR        (a cache class)
 *   SetEnvIf Request_URI "regex" VAR                (which paths are in it)
 *   <FilesMatch "regex"> Header always set Cache-Control "value"
 *   AddType type .ext [.ext ...]
 * Lines starting with "#" are comments.
 *
 * Plain TypeScript without enums or other non-erasable syntax, so Node runs
 * it directly (type stripping, Node 22.18 or later) from the .mjs scripts.
 *
 * By Dr. Saad Islam
 */
import { readFileSync } from 'node:fs'

/** Location of the production rules, relative to the web project. */
export const HTACCESS_URL = new URL('../public/.htaccess', import.meta.url)

/** Headers every response of the site must carry (checked when the rules are read). */
export const REQUIRED_SECURITY_HEADERS = [
  'Content-Security-Policy',
  'Permissions-Policy',
  'X-Frame-Options',
  'Cross-Origin-Opener-Policy',
  'Cross-Origin-Embedder-Policy',
  'Cross-Origin-Resource-Policy',
  'X-Content-Type-Options',
  'Referrer-Policy',
] as const

export interface CacheClass {
  /** Environment variable that selects the class. */
  env: string
  /** Cache-Control value sent for it. */
  value: string
  /** Request path patterns that set the variable. */
  patterns: RegExp[]
}

export interface HtaccessRules {
  /** `Header always set` outside any FilesMatch: sent on every response. */
  siteHeaders: Record<string, string>
  /** Cache classes chosen by request path. */
  cacheClasses: CacheClass[]
  /** Cache-Control of files whose name matches `pattern` (the pages). */
  fileCache: Array<{ pattern: RegExp; value: string }>
  /** File extension (with the dot) to Content-Type, from AddType. */
  types: Record<string, string>
}

/** The .htaccess text without comment lines and blank lines, each line trimmed. */
export function directiveLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
}

/**
 * Converts an Apache (PCRE) pattern to a JavaScript RegExp. The patterns of
 * this file use only syntax both understand (anchors, classes, groups,
 * lookahead, counted repeats).
 */
function toRegExp(pattern: string): RegExp {
  return new RegExp(pattern)
}

const QUOTED = '"((?:[^"\\\\]|\\\\.)*)"'

/** Parses the rules of an .htaccess text (see the forms above). */
export function parseHtaccess(text: string): HtaccessRules {
  const siteHeaders: Record<string, string> = {}
  const cacheByEnv = new Map<string, string>()
  const patternsByEnv = new Map<string, RegExp[]>()
  const fileCache: Array<{ pattern: RegExp; value: string }> = []
  const types: Record<string, string> = {}
  let filesMatch: RegExp | null = null

  for (const line of directiveLines(text)) {
    let m: RegExpMatchArray | null
    if ((m = line.match(new RegExp(`^<FilesMatch\\s+${QUOTED}>$`, 'i')))) {
      filesMatch = toRegExp(m[1])
      continue
    }
    if (/^<\/FilesMatch>$/i.test(line)) {
      filesMatch = null
      continue
    }
    if ((m = line.match(new RegExp(`^Header\\s+always\\s+set\\s+(\\S+)\\s+${QUOTED}$`, 'i')))) {
      if (filesMatch) {
        if (m[1].toLowerCase() === 'cache-control') fileCache.push({ pattern: filesMatch, value: m[2] })
      } else {
        siteHeaders[m[1]] = m[2]
      }
      continue
    }
    if ((m = line.match(new RegExp(`^Header\\s+set\\s+Cache-Control\\s+${QUOTED}\\s+env=(\\w+)$`, 'i')))) {
      cacheByEnv.set(m[2], m[1])
      continue
    }
    if ((m = line.match(new RegExp(`^SetEnvIf\\s+Request_URI\\s+${QUOTED}\\s+(\\w+)$`)))) {
      const list = patternsByEnv.get(m[2]) ?? []
      list.push(toRegExp(m[1]))
      patternsByEnv.set(m[2], list)
      continue
    }
    if ((m = line.match(/^AddType\s+(\S+)\s+((?:\.\w+\s*)+)$/i))) {
      for (const ext of m[2].trim().split(/\s+/)) types[ext.toLowerCase()] = m[1]
    }
  }

  const cacheClasses: CacheClass[] = [...cacheByEnv].map(([env, value]) => ({ env, value, patterns: patternsByEnv.get(env) ?? [] }))
  return { siteHeaders, cacheClasses, fileCache, types }
}

/** Reads and parses public/.htaccess. */
export function readHtaccess(url: URL = HTACCESS_URL): { text: string; rules: HtaccessRules } {
  const text = readFileSync(url, 'utf8')
  return { text, rules: parseHtaccess(text) }
}

/**
 * The headers every response gets (the `Header always set` lines). Throws
 * when one of REQUIRED_SECURITY_HEADERS is missing, so a broken .htaccess
 * cannot go unnoticed by `vite preview` and the tests.
 */
export function siteHeadersOf(rules: HtaccessRules): Record<string, string> {
  const missing = REQUIRED_SECURITY_HEADERS.filter((k) => !rules.siteHeaders[k])
  if (missing.length > 0) throw new Error(`.htaccess: no "Header always set" line for ${missing.join(', ')}`)
  return { ...rules.siteHeaders }
}

/** Cache classes whose patterns match a request path (each path should be in at most one). */
export function cacheClassesFor(rules: HtaccessRules, requestPath: string): CacheClass[] {
  return rules.cacheClasses.filter((c) => c.patterns.some((re) => re.test(requestPath)))
}

/** The Apache module each directive of this kind belongs to (the directive must sit inside its <IfModule>). */
const DIRECTIVE_MODULE: Array<[RegExp, string]> = [
  [/^Rewrite(Engine|Base|Cond|Rule|Options)\b/i, 'mod_rewrite.c'],
  [/^(Request)?Header\b/i, 'mod_headers.c'],
  [/^(SetEnvIf|SetEnvIfNoCase|BrowserMatch)\b/i, 'mod_setenvif.c'],
  [/^(AddType|AddCharset|AddEncoding|AddLanguage|ForceType|RemoveType)\b/i, 'mod_mime.c'],
  [/^AddOutputFilterByType\b/i, 'mod_filter.c'],
  [/^Expires(Active|ByType|Default)\b/i, 'mod_expires.c'],
  [/^(DirectoryIndex|DirectorySlash)\b/i, 'mod_dir.c'],
  [/^(SetEnv|UnsetEnv|PassEnv)\b/i, 'mod_env.c'],
]

/**
 * Directives that must never be in this file: not allowed in .htaccess
 * (Apache answers every request with 500), not supported by LiteSpeed, or
 * likely to break the site on shared hosting.
 */
const FORBIDDEN: Array<[RegExp, string]> = [
  [/^<(Directory|DirectoryMatch|Location|LocationMatch|VirtualHost|Proxy)\b/i, 'not allowed in .htaccess'],
  [/^<(If|ElseIf|Else)\b/i, '<If> is not documented as supported by LiteSpeed'],
  [/^<IfModule\s+!/i, 'LiteSpeed ignores <IfModule> and would run a "not loaded" block too'],
  [/^(Alias|AliasMatch|ScriptAlias|LoadModule|Listen|ServerName|DocumentRoot|ProxyPass\w*)\b/i, 'not allowed in .htaccess'],
  [/^(DeflateAlterETag|BrotliAlterETag|LimitInternalRecursion)\b/i, 'server configuration only, not allowed in .htaccess'],
  [/^Header\s+(always\s+)?edit\*?\b/i, 'LiteSpeed does not support Header edit'],
  [/^(php_value|php_flag|php_admin_value|php_admin_flag)\b/i, 'PHP settings: the site has no PHP'],
  [/^Options\b.*([+]?FollowSymLinks|\bAll\b|ExecCGI|Includes)/i, 'cPanel servers allow only some Options in .htaccess (500 otherwise)'],
  [/^RewriteRule\b.*\[[^\]]*\bP\b/i, 'proxying is not allowed on shared hosting'],
]

/**
 * Problems in an .htaccess text that could take the site down on Apache or
 * LiteSpeed, or that break the house rules (ASCII only, so no em or en
 * dash; the byline first). Empty when the file is fine.
 */
export function lintHtaccess(text: string): string[] {
  const problems: string[] = []
  const firstLine = text.split(/\r?\n/).find((l) => l.trim() !== '')
  if (firstLine !== '# OpthaAI, by Dr. Saad Islam') problems.push('the first line must be "# OpthaAI, by Dr. Saad Islam"')
  if (/[^\x09\x0a\x0d\x20-\x7e]/.test(text)) problems.push('only plain ASCII characters are allowed (no em or en dashes, no curly quotes)')
  if (/\r/.test(text)) problems.push('use Unix line endings')

  const stack: Array<{ tag: string; arg: string }> = []
  for (const line of directiveLines(text)) {
    const open = line.match(/^<(\w+)\s+([^>]*)>$/)
    if (open) {
      stack.push({ tag: open[1].toLowerCase(), arg: open[2].trim().replace(/^"|"$/g, '') })
    }
    const close = line.match(/^<\/(\w+)>$/)
    if (close) {
      const top = stack.pop()
      if (!top || top.tag !== close[1].toLowerCase()) problems.push(`unbalanced </${close[1]}>`)
    }
    for (const [re, why] of FORBIDDEN) if (re.test(line)) problems.push(`"${line}": ${why}`)
    if (open || close) continue
    const word = line.split(/\s+/)[0]
    const modules = stack.filter((s) => s.tag === 'ifmodule').map((s) => s.arg.toLowerCase())
    for (const [re, mod] of DIRECTIVE_MODULE) {
      if (re.test(word) && !modules.includes(mod)) problems.push(`${word} must be inside <IfModule ${mod}>`)
    }
    if (/^AddOutputFilterByType\b/i.test(word)) {
      const filter = line.split(/\s+/)[1] ?? ''
      for (const [name, mod] of [['DEFLATE', 'mod_deflate.c'], ['BROTLI_COMPRESS', 'mod_brotli.c']]) {
        if (filter.split(';').includes(name) && !modules.includes(mod)) problems.push(`${name} must be inside <IfModule ${mod}>`)
      }
    }
  }
  for (const s of stack) problems.push(`<${s.tag} ${s.arg}> is never closed`)
  return problems
}

/**
 * Cache-Control the server sends for a successful response: by the name of
 * the file served (`servedFile`, for example "about.html" for /about), else
 * by the class of the request path, else none.
 */
export function cacheControlFor(rules: HtaccessRules, requestPath: string, servedFile: string): string | null {
  const base = servedFile.slice(servedFile.lastIndexOf('/') + 1)
  const byFile = rules.fileCache.find((f) => f.pattern.test(base))
  if (byFile) return byFile.value
  const classes = cacheClassesFor(rules, requestPath)
  return classes.length > 0 ? classes[classes.length - 1].value : null
}
