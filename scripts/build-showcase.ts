#!/usr/bin/env bun
/**
 * Builds the public showcase (showcase/) into showcase/dist: a static site, ready for any static
 * host. `bun run build:showcase`.
 *
 * - Each page is rendered to HTML here, in the default theme, with its own title, description,
 *   canonical address, share tags and JSON-LD; the browser then makes it interactive.
 * - One stylesheet and the scripts, with hashed names (cached for a year); `sitemap.xml`,
 *   `robots.txt`, `404.html`, a favicon and whatever is in showcase/public (the share image).
 * - `_headers`: the security headers and the Content-Security-Policy. The one inline script (the
 *   theme, applied before the first paint) is allowed by its hash.
 * - A size budget, checked at the end.
 *
 * Settings, from the environment:
 *   SHOWCASE_ORIGIN   the site's address (default: the one in showcase/site.ts)
 *   CF_BEACON_TOKEN   a Cloudflare Web Analytics token; without it no analytics script is added
 *   SHOWCASE_PREVIEW  1 for a preview build: no indexing (robots.txt and an X-Robots-Tag header) and
 *                     no analytics. Cloudflare's builder sets this by itself on every branch but
 *                     `showcase` (WORKERS_CI_BRANCH).
 */
import { $, Glob } from 'bun'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import pkg from '../package.json'
import { configure, specimenCss } from '../playground/specimens'
import { App } from '../showcase/app'
import { HEAD_SCRIPT, PAGES, SITE, type PageInfo } from '../showcase/site'

const OUT = 'showcase/dist'
const origin = (Bun.env.SHOWCASE_ORIGIN ?? SITE.origin).replace(/\/+$/, '')
if (!/^https?:\/\/[\w.-]+(:\d+)?$/.test(origin)) throw new Error(`SHOWCASE_ORIGIN is not an origin: ${origin}`)
const beaconToken = Bun.env.CF_BEACON_TOKEN ?? ''
if (beaconToken && !/^[a-f0-9]{32}$/.test(beaconToken)) throw new Error('CF_BEACON_TOKEN is not a 32-character token')
const today = new Date().toISOString().slice(0, 10)
/**
 * A preview build: Cloudflare's builder on any branch but the one the site is deployed from, or
 * SHOWCASE_PREVIEW=1. A preview is for review, not for search engines.
 */
const PRODUCTION_BRANCH = 'showcase'
const preview = Bun.env.SHOWCASE_PREVIEW === '1' || (Bun.env.WORKERS_CI === '1' && Bun.env.WORKERS_CI_BRANCH !== PRODUCTION_BRANCH)
const version = pkg.version

const esc = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
/** JSON for a <script> block: no `<`, so nothing in it can close the block. */
const json = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003c')
const gzip = (data: Uint8Array | string) => Bun.gzipSync(typeof data === 'string' ? data : new Uint8Array(data)).length
const sha256 = (text: string) => new Bun.CryptoHasher('sha256').update(text).digest('base64')

await $`rm -rf ${OUT}`

// 1. The scripts: one entry, and what loads later (the menus and popovers, with UI SDK) in its own chunks.
const scripts = await Bun.build({
  entrypoints: ['showcase/client.tsx'],
  outdir: `${OUT}/assets`,
  target: 'browser',
  minify: true,
  splitting: true,
  naming: { entry: '[name]-[hash].[ext]', chunk: 'chunk-[hash].[ext]' },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
})
if (!scripts.success) {
  for (const log of scripts.logs) console.error(log)
  process.exit(1)
}
const entry = scripts.outputs.find((output) => output.kind === 'entry-point')
if (!entry) throw new Error('the build produced no entry script')
const asset = (path: string) => `/assets/${path.split('/').pop()}`
const entryUrl = asset(entry.path)

// 2. One stylesheet: the scales, every theme under its own `data-kit-theme`, the kit's sheets, the page's own.
const sheetsIn = (dir: string) => [...new Glob('*.css').scanSync({ cwd: dir })].sort().map((name) => `${dir}/${name}`)
const sources = [
  ...sheetsIn('src/ui/styles'),
  ...sheetsIn('src/ui/patterns/styles'),
  ...sheetsIn('src/ui/frame/styles'),
  ...sheetsIn('src/ui/results/styles'),
  ...sheetsIn('src/ui/overlay/styles'),
  'playground/ui.css',
  'showcase/showcase.css',
]
const css = [
  // UI SDK's own rules go in this layer, under everything of ours (its docs ask for this first line).
  '@layer ui-sdk;',
  specimenCss({ scoped: true }),
  ...(await Promise.all(sources.map((path) => Bun.file(path).text()))),
].join('\n')
await Bun.write(`${OUT}/.site.css`, css)
const styles = await Bun.build({ entrypoints: [`${OUT}/.site.css`], outdir: `${OUT}/assets`, minify: true, naming: 'site-[hash].[ext]' })
if (!styles.success) {
  for (const log of styles.logs) console.error(log)
  process.exit(1)
}
await $`rm ${OUT}/.site.css`
const styleUrl = asset(styles.outputs[0]!.path)

// 3. The pages.
const shareImage = (await Bun.file('showcase/public/og.png').exists()) ? `${origin}/og.png` : null
// A preview's visits are not the site's visits.
const beacon = preview ? '' : beaconToken
const analytics = beacon
  ? `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='${esc(json({ token: beacon }))}'></script>`
  : ''

function document(page: PageInfo | null): string {
  configure({ theme: 'neutral', scheme: null, lang: 'en', long: false })
  const body = renderToString(createElement(App, { page: page?.id ?? 'not-found', version }))
  const title = page?.title ?? `Page not found | ${SITE.name}`
  const description = page?.description ?? 'This page does not exist.'
  const url = page ? `${origin}${page.path}` : null
  const structured = page
    ? page.id === 'home'
      ? [
          { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE.name, url: `${origin}/`, description },
          {
            '@context': 'https://schema.org',
            '@type': 'SoftwareSourceCode',
            name: SITE.packageName,
            description,
            codeRepository: SITE.repository,
            programmingLanguage: 'TypeScript',
            runtimePlatform: 'React',
            license: 'https://opensource.org/license/mit',
            version,
          },
        ]
      : [
          {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: SITE.name, item: `${origin}/` },
              { '@type': 'ListItem', position: 2, name: page.nav, item: url },
            ],
          },
        ]
    : []
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}">`,
    page ? `<link rel="canonical" href="${esc(url!)}">` : '<meta name="robots" content="noindex">',
    '<meta name="color-scheme" content="light dark">',
    '<meta property="og:type" content="website">',
    `<meta property="og:site_name" content="${esc(SITE.name)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    ...(url ? [`<meta property="og:url" content="${esc(url)}">`] : []),
    ...(shareImage
      ? [
          `<meta property="og:image" content="${esc(shareImage)}">`,
          '<meta property="og:image:width" content="1200">',
          '<meta property="og:image:height" content="630">',
          `<meta property="og:image:alt" content="${esc(`${SITE.name}: buttons, form fields and cards in several themes`)}">`,
          '<meta name="twitter:card" content="summary_large_image">',
          `<meta name="twitter:image" content="${esc(shareImage)}">`,
        ]
      : ['<meta name="twitter:card" content="summary">']),
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(description)}">`,
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    `<link rel="stylesheet" href="${styleUrl}">`,
    `<link rel="modulepreload" href="${entryUrl}">`,
    `<script>${HEAD_SCRIPT}</script>`,
    ...structured.map((item) => `<script type="application/ld+json">${json(item)}</script>`),
  ]
  return `<!doctype html>
<html lang="en" data-kit-theme="neutral">
<head>
${head.join('\n')}
</head>
<body>
<div id="root" data-page="${page?.id ?? 'not-found'}" data-version="${esc(version)}">${body}</div>
<script type="module" src="${entryUrl}"></script>
${analytics}
</body>
</html>
`
}

const written: { path: string; html: string }[] = []
for (const page of PAGES) {
  const html = document(page)
  await Bun.write(`${OUT}${page.path}index.html`, html)
  written.push({ path: page.path, html })
}
await Bun.write(`${OUT}/404.html`, document(null))

// 4. What search engines and browsers ask for.
await Bun.write(
  `${OUT}/sitemap.xml`,
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${PAGES.map((page) => `  <url><loc>${esc(`${origin}${page.path}`)}</loc><lastmod>${today}</lastmod></url>`).join('\n')}
</urlset>
`,
)
await Bun.write(
  `${OUT}/robots.txt`,
  preview ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`,
)
await Bun.write(
  `${OUT}/favicon.svg`,
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#18181b"/><rect x="7" y="9" width="18" height="6" rx="3" fill="#fafafa"/><rect x="7" y="18" width="11" height="6" rx="3" fill="#a1a1aa"/></svg>\n',
)
// The share buttons' icons, where the specimens look for them.
await Bun.write(`${OUT}/share-icons.svg`, Bun.file('src/ui/share-icons.svg'))
for (const file of new Glob('**/*').scanSync({ cwd: 'showcase/public', onlyFiles: true }))
  await Bun.write(`${OUT}/${file}`, Bun.file(`showcase/public/${file}`))

// 5. Headers. The specimens set a few inline `style` attributes (colour swatches), so those are
//    allowed everywhere. On the overlays page UI SDK also adds a <style> element at run time, and a
//    static page can't give it a nonce: that page alone allows inline style elements.
const policy = (styleSrc: string) =>
  [
    "default-src 'none'",
    `script-src 'self' 'sha256-${sha256(HEAD_SCRIPT)}' https://static.cloudflareinsights.com`,
    `style-src ${styleSrc}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self' https://cloudflareinsights.com",
    "frame-src 'self'",
    "frame-ancestors 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
await Bun.write(
  `${OUT}/_headers`,
  `/*
  Content-Security-Policy: ${policy("'self'")}
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Strict-Transport-Security: max-age=31536000
  Cross-Origin-Opener-Policy: same-origin${preview ? '\n  X-Robots-Tag: noindex' : ''}

/overlays/*
  ! Content-Security-Policy
  Content-Security-Policy: ${policy("'self' 'unsafe-inline'")}

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`,
)

// 6. The budget: what a first visit to a page downloads, gzipped.
const files = new Map<string, Uint8Array>()
for (const output of [...scripts.outputs, ...styles.outputs]) files.set(asset(output.path), await Bun.file(output.path).bytes())
/** The entry and every chunk it imports right away (not the ones it loads later with import()). */
function firstLoad(url: string, seen = new Set<string>()): Set<string> {
  if (seen.has(url)) return seen
  seen.add(url)
  const code = new TextDecoder().decode(files.get(url))
  for (const [, path] of code.matchAll(/(?:from|import)\s*"\.\/([\w.-]+\.js)"/g)) firstLoad(`/assets/${path}`, seen)
  return seen
}
const first = [...firstLoad(entryUrl)]
const firstJs = first.reduce((sum, url) => sum + gzip(files.get(url)!), 0)
const laterJs = [...files.keys()]
  .filter((url) => url.endsWith('.js') && !first.includes(url))
  .reduce((sum, url) => sum + gzip(files.get(url)!), 0)
const rows: [what: string, size: number, budget: number][] = [
  // React and React DOM are most of this. The budget sits just above today's size, so growth is noticed.
  ['scripts, first load', firstJs, 90 * 1024],
  ['scripts, loaded later (menus and popovers)', laterJs, 100 * 1024],
  ['stylesheet', gzip(files.get(styleUrl)!), 16 * 1024],
  ...written.map(({ path, html }): [string, number, number] => [`${path} (HTML)`, gzip(html), 30 * 1024]),
]
const kB = (bytes: number) => `${(bytes / 1024).toFixed(2)} kB`
const width = Math.max(...rows.map(([what]) => what.length))
console.log(`${'gzipped'.padEnd(width)}  ${'size'.padStart(9)}  ${'budget'.padStart(9)}`)
for (const [what, size, budget] of rows)
  console.log(`${what.padEnd(width)}  ${kB(size).padStart(9)}  ${kB(budget).padStart(9)}${size > budget ? '  ✗ over' : ''}`)
if (rows.some(([, size, budget]) => size > budget)) {
  console.error('✗ The showcase is over its size budget.')
  process.exit(1)
}
console.log(
  `✓ Showcase built in ${OUT}: ${PAGES.length} pages for ${origin}${shareImage ? '' : ' (no share image yet: showcase/public/og.png)'}${beacon ? ', with analytics' : ''}${preview ? ' (a preview: not indexed)' : ''}.`,
)
