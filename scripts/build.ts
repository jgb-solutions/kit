/**
 * Builds the package: one ESM file per subpath export (dist/<name>.js), their type declarations
 * (tsc, tsconfig.build.json), the stylesheets of kit/admin and kit/account (dist/<module>/styles.css,
 * from src/<module>/styles/*.css in name order), kit/ui's (dist/ui/core.css, the same way) and kit/tokens'
 * (written from the token data in src/tokens). Dependencies stay external, so the app's bundler dedupes them.
 */
import type { BunPlugin } from 'bun'
import { readdirSync, rmSync } from 'node:fs'
import { ADMIN_THEME_SCOPE, adminTheme, neutralTheme, scaleCss, themeCss } from '../src/tokens'
import { entrypoints } from './entrypoints'

rmSync('dist', { recursive: true, force: true })

/** kit/search/react stays three files: the shared logic is kit/search's own (one copy for app and box), the pop-up loads on first use. */
const searchFiles: BunPlugin = {
  name: 'search-files',
  setup(build) {
    build.onResolve({ filter: /^(\.\.\/\.\.\/search|\.\/SearchPanel)$/ }, ({ path, importer }) =>
      importer.includes('/src/search/react/') ? { path: `${path}.js`, external: true } : undefined,
    )
  },
}

const result = await Bun.build({
  entrypoints: [...entrypoints().map((entry) => entry.source), './src/search/react/SearchPanel.tsx'],
  outdir: 'dist',
  root: 'src',
  format: 'esm',
  // Runtime-neutral: Web Crypto and fetch only, so Bun, Node and Cloudflare Workers all run it.
  target: 'browser',
  packages: 'external',
  splitting: false,
  minify: false,
  sourcemap: 'none',
  plugins: [searchFiles],
  // kit/admin: the production JSX runtime (react/jsx-runtime), whatever NODE_ENV the build runs with.
  jsx: { development: false },
})
if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}

// One stylesheet each for kit/admin and kit/account, their sheets in name order (00-tokens.css first).
// The app imports it once ('@jgb-solutions/kit/admin/styles.css', '@jgb-solutions/kit/account/styles.css').
for (const module of ['admin', 'account']) {
  const dir = `src/${module}/styles`
  const sheets = readdirSync(dir)
    .filter((name) => name.endsWith('.css'))
    .sort()
  await Bun.write(`dist/${module}/styles.css`, (await Promise.all(sheets.map((name) => Bun.file(`${dir}/${name}`).text()))).join('\n'))
}

// kit/admin/frame: the frame with its toasts, and the list page apart, for an admin without lists of its own.
const next = (name: string) => Bun.file(`src/admin-next/styles/${name}.css`).text()
await Bun.write('dist/admin/frame.css', `${await next('10-frame')}\n${await next('30-toast')}`)
await Bun.write('dist/admin/list.css', await next('20-list'))

// kit/ui: one stylesheet for the core components, its sheets in name order.
const uiSheets = readdirSync('src/ui/styles')
  .filter((name) => name.endsWith('.css'))
  .sort()
await Bun.write('dist/ui/core.css', (await Promise.all(uiSheets.map((name) => Bun.file(`src/ui/styles/${name}`).text()))).join('\n'))
// kit/ui's patterns for content sites (rails, share buttons, ad slots): their own stylesheet, so a
// page without them (the admin) doesn't carry their rules.
const patternSheets = readdirSync('src/ui/patterns/styles')
  .filter((name) => name.endsWith('.css'))
  .sort()
await Bun.write(
  'dist/ui/patterns.css',
  (await Promise.all(patternSheets.map((name) => Bun.file(`src/ui/patterns/styles/${name}`).text()))).join('\n'),
)
// The share buttons' icons: one file an app serves and the browser caches.
await Bun.write('dist/ui/share-icons.svg', Bun.file('src/ui/share-icons.svg'))
// kit/ui/overlays: its own stylesheet, loaded with the overlays' code, after first paint.
const overlaySheets = readdirSync('src/ui/overlay/styles')
  .filter((name) => name.endsWith('.css'))
  .sort()
await Bun.write(
  'dist/ui/overlays.css',
  (await Promise.all(overlaySheets.map((name) => Bun.file(`src/ui/overlay/styles/${name}`).text()))).join('\n'),
)

// kit/tokens: the fixed scales, the two themes the kit ships and the Tailwind mapping. The CSS is written
// from the same data the contrast check and the native theme read, so the three can't drift apart.
await Bun.write('dist/tokens.css', scaleCss())
await Bun.write('dist/tokens/themes/neutral.css', themeCss(neutralTheme))
// Scoped: the admin keeps its look inside an app with another theme (data-kit-theme="admin" on its root).
await Bun.write('dist/tokens/themes/admin.css', themeCss(adminTheme, { scope: ADMIN_THEME_SCOPE }))
await Bun.write('dist/tokens/tailwind.css', await Bun.file('src/tokens/tailwind.css').text())

// kit/search, kit/update and kit/theme: their stylesheets, and the Svelte components as written, which the app's own Svelte
// compiles. Their imports name the built files: `../../search.ts` in here is `../../search.js` there, one module for app and box.
const svelteFiles = {
  search: ['SearchBox.svelte', 'SearchPanel.svelte', 'index.js'],
  update: ['UpdateNote.svelte', 'index.js'],
  theme: ['ThemeSwitch.svelte', 'index.js'],
}
for (const [module, names] of Object.entries(svelteFiles)) {
  await Bun.write(`dist/${module}.css`, Bun.file(`src/${module}/styles.css`))
  for (const name of names) {
    const source = await Bun.file(`src/${module}/svelte/${name}`).text()
    await Bun.write(`dist/${module}/svelte/${name}`, source.replace(/(from '\.[^']*)\.ts'/g, "$1.js'"))
  }
  await Bun.write(`dist/${module}/svelte/index.d.ts`, Bun.file(`src/${module}/svelte/${module === 'search' ? 'public' : 'index'}.d.ts`))
}

const types = Bun.spawnSync(['bunx', 'tsc', '-p', 'tsconfig.build.json'], { stdout: 'inherit', stderr: 'inherit' })
if (types.exitCode !== 0) process.exit(types.exitCode ?? 1)
console.log(`Built ${result.outputs.length} module(s) and their types in dist/.`)
