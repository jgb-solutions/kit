/**
 * The design system's size budgets (kit/tokens, kit/ui), checked in CI after the build: each file's
 * gzipped size against its budget, what one component costs an app that imports only that one (so
 * tree-shaking is proven, not assumed), and that the core components carry no behaviour library.
 * `bun run check:size`. Prints the table that goes in each PR.
 */
import { gzipSync } from 'node:zlib'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { sveltePlugin } from './svelte-plugin'

const kB = (bytes: number) => `${(bytes / 1024).toFixed(2)} kB`
const rows: { what: string; size: number; budget: number }[] = []
const problems: string[] = []

/** Stylesheets and whole modules, gzipped as a server would send them. */
const FILES: [path: string, budget: number][] = [
  ['dist/tokens.css', 2 * 1024],
  ['dist/tokens/themes/neutral.css', 2 * 1024],
  ['dist/tokens/themes/admin.css', 2 * 1024],
  ['dist/tokens/tailwind.css', 1 * 1024],
  ['dist/ui/core.css', 8 * 1024],
  ['dist/ui/overlays.css', 4 * 1024],
  ['dist/ui/patterns.css', 4 * 1024],
  ['dist/search.css', 2 * 1024],
  ['dist/admin/frame.css', 4 * 1024],
  ['dist/admin/list.css', 5 * 1024],
]
for (const [path, budget] of FILES) {
  if (!existsSync(path)) {
    problems.push(`${path} is missing (bun run build)`)
    continue
  }
  rows.push({ what: path, size: gzipSync(await Bun.file(path).bytes()).length, budget })
}

/** What an app's bundle gains from an import: minified and gzipped, React left out (the app already has it). */
async function cost(what: string, source: string, budget: number, behaviours: 'none' | 'allowed' = 'none') {
  const dir = mkdtempSync(join(tmpdir(), 'kit-size-'))
  try {
    await Bun.write(join(dir, 'entry.ts'), source)
    const result = await Bun.build({
      entrypoints: [join(dir, 'entry.ts')],
      minify: true,
      target: 'browser',
      format: 'esm',
      external: ['react', 'react-dom', 'react/jsx-runtime', 'react-native', 'react-native-svg'],
      define: { 'process.env.NODE_ENV': '"production"' },
    })
    if (!result.success) {
      problems.push(`${what}: didn't bundle: ${result.logs.map((log) => log.message).join('; ')}`)
      return
    }
    const code = await result.outputs[0]!.text()
    // Bundled in, UI SDK leaves no import to look for, but its slot names come with it. The core must stay tiny.
    if (behaviours === 'none' && /@ui-sdk\/|dialog-content|menu-content/.test(code))
      problems.push(`${what}: pulls in UI SDK, which must stay out of the first load`)
    rows.push({ what, size: gzipSync(code).length, budget })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
const ui = JSON.stringify(resolve('dist/ui.js'))
const tokens = JSON.stringify(resolve('dist/tokens.js'))
const keep = (names: string) => `import { ${names} } from ${ui}; globalThis.__keep = [${names}]`
await cost('kit/ui: Button alone', keep('Button'), 1.5 * 1024)
await cost('kit/ui: Field + Input alone', keep('Field, FieldLabel, FieldError, Input'), 1.5 * 1024)
// Dialogs are the browser's own <dialog>: no behaviour library, so a confirm is part of the first load.
await cost('kit/ui: ConfirmDialog alone', keep('ConfirmDialog'), 3 * 1024)
await cost('kit/ui: Dialog and its parts', keep('Dialog, DialogHeader, DialogTitle, DialogBody, DialogFooter, DialogClose'), 3 * 1024)
await cost(
  'kit/ui: Rail and its parts',
  keep('Rail, RailHeader, RailHeading, RailTitle, RailMore, RailArrows, RailTrack, RailItem'),
  2 * 1024,
)
await cost('kit/ui: ShareButtons alone', keep('ShareButtons'), 2 * 1024)
await cost('kit/ui: AdSlot alone', keep('AdSlot, pickHouseAd'), 1.5 * 1024)
// kit/admin/frame: the frame alone, then with the list page.
const frame = JSON.stringify(resolve('dist/admin/frame.js'))
const fromFrame = (names: string) => `import { ${names} } from ${frame}; globalThis.__keep = [${names}]`
await cost('kit/admin/frame: the frame and header', fromFrame('AdminFrame, AdminSearch, PageHeader'), 6 * 1024)
await cost(
  'kit/admin/frame: with the list page',
  fromFrame('AdminFrame, PageHeader, ResourceIndex, parseListQuery, useAdminToast'),
  16 * 1024,
)
// kit/shell/native: what an Expo app's JS bundle gains (React and React Native left out, as the app has them).
const shell = JSON.stringify(resolve('dist/shell/native.js'))
await cost('kit/shell/native: header, menu and search', `import * as all from ${shell}; globalThis.__keep = Object.values(all)`, 9 * 1024)
// kit/products/native: the JGB products screen, with the feed's parser, its words in four languages and the logo.
const products = JSON.stringify(resolve('dist/products/native.js'))
await cost(
  'kit/products/native: the JGB products screen',
  `import * as all from ${products}; globalThis.__keep = Object.values(all)`,
  10 * 1024,
)
// kit/products/effect: for servers alone, Effect included. Schema would make this 100 kB more in Bun's bundles: it stays out.
await cost(
  'kit/products/effect: the feed, with Effect',
  `import { readProductsFeed } from ${JSON.stringify(resolve('dist/products/effect.js'))}; globalThis.__keep = readProductsFeed`,
  22 * 1024,
)
// kit/access: for servers alone, jose and Effect included.
await cost(
  'kit/access: the check, with jose and Effect',
  `import { verifyAccess } from ${JSON.stringify(resolve('dist/access.js'))}; globalThis.__keep = verifyAccess`,
  30 * 1024,
)
await cost('kit/ui: every core component', `import * as all from ${ui}; globalThis.__keep = Object.values(all)`, 9 * 1024)
await cost(
  'kit/tokens: nativeTheme + a theme',
  `import { nativeTheme, neutralTheme } from ${tokens}; globalThis.__keep = [nativeTheme, neutralTheme]`,
  3 * 1024,
)

// kit/search/svelte: what the box adds to a Svelte app's first load, then what its pop-up adds on first use. Svelte's
// own code is left out: the app has it. (Its words in three languages are in the first number.)
{
  const dir = mkdtempSync(join(tmpdir(), 'kit-size-'))
  await Bun.write(
    join(dir, 'entry.js'),
    `import { SearchBox } from ${JSON.stringify(resolve('dist/search/svelte/index.js'))}; globalThis.__keep = SearchBox`,
  )
  const result = await Bun.build({
    entrypoints: [join(dir, 'entry.js')],
    outdir: join(dir, 'out'),
    minify: true,
    splitting: true,
    target: 'browser',
    format: 'esm',
    external: ['svelte', 'svelte/*'],
    plugins: [sveltePlugin('client')],
  })
  // The pop-up is whatever holds its parts and isn't the entry.
  const sizes = { box: 0, popup: 0 }
  for (const file of result.outputs) {
    const code = await file.text()
    sizes[file.kind !== 'entry-point' && code.includes('search-recent') ? 'popup' : 'box'] += gzipSync(code).length
  }
  rows.push({ what: 'kit/search/svelte: the box', size: sizes.box, budget: 5 * 1024 })
  rows.push({ what: 'kit/search/svelte: its pop-up, on first use', size: sizes.popup, budget: 3 * 1024 })
  if (!sizes.popup) problems.push("kit/search/svelte: the pop-up isn't a file of its own")
  rmSync(dir, { recursive: true, force: true })
}

// kit/update: what it adds to a page's first load, the note included (after a deploy its own file could be gone).
for (const [name, parts, external] of [
  ['react', 'connectRouter, UpdateError, UpdateNote', ['react', 'react/jsx-runtime']],
  ['svelte', 'connectNavigation, pageBroke, UpdateNote', ['svelte', 'svelte/*']],
] as const) {
  const dir = mkdtempSync(join(tmpdir(), 'kit-size-'))
  await Bun.write(
    join(dir, 'entry.js'),
    `import { updates, UPDATE_TEXT_EN } from ${JSON.stringify(resolve('dist/update.js'))}
import { ${parts} } from ${JSON.stringify(resolve(`dist/update/${name}/index.js`))}
globalThis.__keep = [updates, UPDATE_TEXT_EN, ${parts}]`,
  )
  const result = await Bun.build({
    entrypoints: [join(dir, 'entry.js')],
    minify: true,
    target: 'browser',
    format: 'esm',
    external: [...external],
    plugins: [sveltePlugin('client')],
  })
  rows.push({ what: `kit/update/${name}`, size: gzipSync(await result.outputs[0]!.text()).length, budget: 3.25 * 1024 })
  rmSync(dir, { recursive: true, force: true })
}

// kit/theme: the choice and its three buttons.
for (const [name, external] of [
  ['react', ['react', 'react/jsx-runtime']],
  ['svelte', ['svelte', 'svelte/*']],
] as const) {
  const dir = mkdtempSync(join(tmpdir(), 'kit-size-'))
  await Bun.write(
    join(dir, 'entry.js'),
    `import { siteTheme, THEME_TEXT_EN } from ${JSON.stringify(resolve('dist/theme.js'))}
import { ThemeSwitch } from ${JSON.stringify(resolve(`dist/theme/${name}/index.js`))}
globalThis.__keep = [siteTheme, THEME_TEXT_EN, ThemeSwitch]`,
  )
  const result = await Bun.build({
    entrypoints: [join(dir, 'entry.js')],
    minify: true,
    target: 'browser',
    format: 'esm',
    external: [...external],
    plugins: [sveltePlugin('client')],
  })
  rows.push({ what: `kit/theme/${name}`, size: gzipSync(await result.outputs[0]!.text()).length, budget: 2 * 1024 })
  rmSync(dir, { recursive: true, force: true })
}

// kit/search/react: the same two numbers, React left out.
{
  const dir = mkdtempSync(join(tmpdir(), 'kit-size-'))
  await Bun.write(
    join(dir, 'entry.js'),
    `import { SearchBox } from ${JSON.stringify(resolve('dist/search/react/index.js'))}; globalThis.__keep = SearchBox`,
  )
  const result = await Bun.build({
    entrypoints: [join(dir, 'entry.js')],
    outdir: join(dir, 'out'),
    minify: true,
    splitting: true,
    target: 'browser',
    format: 'esm',
    external: ['react', 'react/jsx-runtime'],
  })
  const sizes = { box: 0, popup: 0 }
  for (const file of result.outputs) {
    const code = await file.text()
    sizes[file.kind !== 'entry-point' && code.includes('search-recent') ? 'popup' : 'box'] += gzipSync(code).length
  }
  rows.push({ what: 'kit/search/react: the box', size: sizes.box, budget: 5 * 1024 })
  rows.push({ what: 'kit/search/react: its pop-up, on first use', size: sizes.popup, budget: 3 * 1024 })
  if (!sizes.popup) problems.push("kit/search/react: the pop-up isn't a file of its own")
  rmSync(dir, { recursive: true, force: true })
}

// Menus, popovers and tooltips, with UI SDK bundled in: what the lazy chunk costs once it does load.
const overlays = JSON.stringify(resolve('dist/ui/overlays.js'))
const overlay = (names: string) => `import { ${names} } from ${overlays}; globalThis.__keep = [${names}]`
await cost('kit/ui/overlays: Popover alone', overlay('Popover, PopoverContent, PopoverTitle'), 60 * 1024, 'allowed')
await cost('kit/ui/overlays: Menu alone', overlay('Menu, MenuContent, MenuItem'), 75 * 1024, 'allowed')
await cost(
  'kit/ui/overlays: all three (the lazy chunk)',
  `import * as all from ${overlays}; globalThis.__keep = Object.values(all)`,
  100 * 1024,
  'allowed',
)

// kit/speed runs on an app's server (a Worker counts its script size), with Connect-ES and protobuf-es bundled in.
const speed = JSON.stringify(resolve('dist/speed.js'))
await cost(
  'kit/speed: the social cards client',
  `import { createSocialCardsClient } from ${speed}; globalThis.__keep = [createSocialCardsClient]`,
  40 * 1024,
)
// kit/speed/client: the HTTP client, with openapi-fetch bundled in.
await cost(
  'kit/speed/client: the HTTP client',
  `import { createSpeedClient } from ${JSON.stringify(resolve('dist/speed/client.js'))}; globalThis.__keep = [createSpeedClient]`,
  24 * 1024,
)

// kit/i18n/names: the four languages' tables come together with countryName (pages that show names only).
const names = JSON.stringify(resolve('dist/i18n/names.js'))
await cost(
  'kit/i18n/names: countryName and the tables',
  `import { countryName } from ${names}; globalThis.__keep = [countryName]`,
  8 * 1024,
)

const width = Math.max(...rows.map((row) => row.what.length))
console.log(`${'gzipped'.padEnd(width)}  ${'size'.padStart(9)}  ${'budget'.padStart(9)}`)
for (const row of rows) {
  const over = row.size > row.budget
  if (over) problems.push(`${row.what} is ${kB(row.size)}, over its ${kB(row.budget)} budget`)
  console.log(`${row.what.padEnd(width)}  ${kB(row.size).padStart(9)}  ${kB(row.budget).padStart(9)}${over ? '  ✗' : ''}`)
}
if (problems.length) {
  for (const problem of problems) console.error(`✗ ${problem}`)
  process.exit(1)
}
console.log('✓ Every size is within its budget.')
