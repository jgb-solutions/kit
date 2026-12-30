/**
 * Checks what would be published, before every publish (prepublishOnly) and in CI:
 * - every subpath export's JavaScript and types exist, and each module loads with its named exports;
 * - each module imports only what it may (IMPORTS below): `access` jose and Effect, `auth/rules`, `auth/browser`, `auth/versions`,
 *   `auth/cache` and `auth/expo` nothing, `auth/redis` Effect, so an app using only those never needs Better Auth or oRPC installed;
 * - kit/account imports React alone, kit/account/native React, React Native and react-native-svg; its
 *   stylesheet stays scoped to .jac-…;
 * - kit/admin imports React alone (react, react/jsx-runtime: production JSX), exports its components,
 *   and its stylesheet (dist/admin/styles.css) stays scoped to the admin (.ja-…); the other modules
 *   never import React, so an app using kit/access or kit/auth bundles no admin or React code;
 * - kit/tokens imports nothing, and its stylesheets hold the tokens and nothing else; kit/ui imports React alone
 *   (no behaviour library: it must stay out of an app's first load), and its stylesheet styles `data-slot`
 *   parts only, inside `:where()`, so it never restyles an app;
 * - Effect reaches server entries only (EFFECT below): never a browser or a phone. Its types show in the …/effect entries alone, so
 *   an app that writes no Effect never meets them;
 * - only jose is a dependency; Better Auth, its passkey plugin, oRPC and React are optional peer dependencies;
 * - the tarball holds only dist/, README.md, CHANGELOG.md, LICENSE and package.json (no sources, tests or secrets);
 * - repository.url names this repo (npm's provenance and trusted publishing require it);
 * - nothing app-specific slipped in: no Access team other than the examples, no 32/64-character hex
 *   IDs (Access AUD tags, account IDs), no addresses outside example.com (README, "What never goes in").
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import pkg from '../package.json'
import { entrypoints } from './entrypoints'

const problems: string[] = []

/** The package's own files a module may import instead of bundling them (scripts/build.ts). */
const FILES: Record<string, readonly string[]> = { './search/react': ['../../search.js', './SearchPanel.js'] }

/** What each module may import (package names, subpaths included). Anything else fails. */
const IMPORTS: Record<string, readonly string[]> = {
  './access': ['jose', 'effect'],
  './access/effect': ['jose', 'effect'],
  './auth': ['better-auth', '@better-auth/passkey', 'effect'],
  './auth/bun': [],
  './auth/server': ['better-auth', '@better-auth/passkey', 'effect'],
  './auth/cache': [],
  './auth/browser': [],
  './auth/versions': [],
  './auth/redis': ['effect'],
  './auth/orpc': ['@orpc/server'],
  './auth/rules': [],
  './auth/address-text': [],
  './auth/expo': [],
  './db': [],
  './log': [],
  './orpc': ['@orpc/server'],
  './i18n': [],
  './i18n/names': [],
  './admin': ['react'],
  './admin/frame': ['react', 'react-dom'],
  './account': ['react'],
  './account/native': ['react', 'react-native', 'react-native-svg'],
  './shell/native': ['react', 'react-native'],
  './products': [],
  // The search box without its drawing.
  './search': [],
  './search/react': ['react'],
  './update': [],
  './update/react': ['react'],
  './theme': [],
  './theme/react': ['react'],
  './products/effect': ['effect'],
  './products/native': ['react', 'react-native', 'react-native-svg'],
  './tokens': [],
  './ui': ['react'],
  // The one module that carries a behaviour library: an app loads it after first paint.
  './ui/overlays': ['react', '@ui-sdk/react'],
  // Checks a test runner sends into the page: no import at all, so they stay self-contained.
  './testing': [],
  // Image addresses through wsrv.nl: no import. Its Playwright check imports types only (erased in the JS, kept in the types).
  './images': [],
  './testing/images': ['@playwright/test'],
  // Speed's clients: Connect-ES over gRPC-Web, and the messages protobuf-es generates.
  './speed': ['@connectrpc/connect', '@connectrpc/connect-web', '@bufbuild/protobuf', 'effect'],
  './speed/effect': ['@connectrpc/connect', '@connectrpc/connect-web', '@bufbuild/protobuf', 'effect'],
  // Speed's HTTP API: openapi-fetch over the runtime's fetch.
  './speed/client': ['openapi-fetch', 'effect'],
  './speed/client/effect': ['openapi-fetch', 'effect'],
}
/**
 * The only entries that may import Effect, all for servers (docs/EFFECT.md). It would add 8 to 24 KB to a page, so an entry is
 * added here on purpose, never by the way.
 */
const EFFECT: readonly string[] = [
  './access',
  './access/effect',
  './auth',
  './auth/redis',
  './auth/server',
  './products/effect',
  './speed',
  './speed/effect',
  './speed/client',
  './speed/client/effect',
]
/** Effect itself, or an `…/effect` entry: what types may not show. */
const namesEffect = (specifier: string) => /(^|\/)effect(\.js)?$|^effect\/|^@effect\//.test(specifier)
/** What brings Effect's code with it: also this package's own entries that run on it, by their path or their name. */
const isEffect = (specifier: string) =>
  namesEffect(specifier) ||
  EFFECT.some((entry) => /^(\.|@jgb-solutions\/kit\/)/.test(specifier) && specifier.replace(/\.[jt]s$/, '').endsWith(entry.slice(1)))
const OPTIONAL_PEERS = [
  'better-auth',
  '@better-auth/passkey',
  '@orpc/server',
  'react',
  'react-dom',
  'react-native',
  'react-native-svg',
  '@playwright/test',
  '@ui-sdk/core',
  '@ui-sdk/react',
  '@bufbuild/protobuf',
  '@connectrpc/connect',
  '@connectrpc/connect-web',
  'openapi-fetch',
  'svelte',
  'effect',
]
/** Modules that only load inside their platform: React Native's own code doesn't run in Bun, so they're checked by their imports alone. */
const NOT_LOADED_HERE: Record<string, string[]> = {
  './account/native': ['SignInOrUp'],
  './shell/native': ['ShellProvider', 'HeaderActions', 'HeaderTitle', 'SideDrawer', 'SearchOverlay', 'openSearch', 'shellText'],
  './products/native': ['JgbProductsScreen', 'ProductsShowcase', 'JgbCredit', 'JgbLogo', 'openProduct', 'useJgbProducts', 'productsText'],
}

const packageOf = (specifier: string) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/')

if (pkg.license !== 'MIT') problems.push(`license is ${pkg.license}, not MIT`)
if (pkg.repository.url !== 'git+https://github.com/jgb-solutions/kit.git') problems.push(`repository.url is ${pkg.repository.url}`)

for (const entry of entrypoints()) {
  for (const file of [entry.js, entry.types]) if (!existsSync(file)) problems.push(`${entry.subpath}: ${file} is missing (bun run build)`)
  if (!existsSync(entry.js)) continue
  const allowed = IMPORTS[entry.subpath]
  if (!allowed) problems.push(`${entry.subpath}: not listed in IMPORTS (scripts/check-package.ts)`)
  // Bare imports only: the build bundles the package's own files, so a relative import means a module leaked out.
  const code = readFileSync(entry.js, 'utf8')
  // The types count too: an app importing only kit/access must type-check without Better Auth.
  const types = existsSync(entry.types) ? readFileSync(entry.types, 'utf8') : ''
  for (const [, specifier] of types.matchAll(/^\s*(?:import|export)\b[^\n]*?\bfrom\s*['"]([^'"]+)['"]/gm)) {
    if (specifier && !specifier.startsWith('.') && !allowed?.includes(packageOf(specifier)))
      problems.push(`${entry.subpath}: its types import ${specifier}, which they may not`)
  }
  const specifiers = [
    ...code.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g), // import … from 'x', export … from 'x'
    ...code.matchAll(/\bimport\s*['"]([^'"]+)['"]/g), // import 'x'
    ...code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g), // import('x')
    ...code.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g), // require('x')
  ].map((match) => match[1]!)
  for (const specifier of specifiers) {
    if (specifier.startsWith('.')) {
      if (!FILES[entry.subpath]?.includes(specifier)) problems.push(`${entry.subpath}: imports the file ${specifier} (should be bundled)`)
    } else if (!allowed?.includes(packageOf(specifier))) problems.push(`${entry.subpath}: imports ${specifier}, which it may not`)
  }
  const promised = NOT_LOADED_HERE[entry.subpath]
  if (promised) {
    const exported = code.match(/export\s*\{([^}]*)\}/)?.[1] ?? ''
    for (const name of promised) if (!new RegExp(`\\b${name}\\b`).test(exported)) problems.push(`${entry.subpath}: doesn't export ${name}`)
    continue
  }
  const module = (await import(`../${entry.js}`)) as Record<string, unknown>
  if (Object.keys(module).length === 0) problems.push(`${entry.subpath}: ${entry.js} exports nothing`)
}

// Effect: every file that is published, also the ones no list above names (Svelte's, and files loaded later).
const effectFiles = new Set(entrypoints().flatMap((entry) => (EFFECT.includes(entry.subpath) ? [entry.js.replace('./', '')] : [])))
/** What a file imports, its comments (which show imports as examples) left out. */
const importsOf = (file: string) =>
  [
    ...readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .matchAll(/(?:\bfrom|\bimport|\bimport\(|\brequire\()\s*['"]([^'"]+)['"]/g),
  ].flatMap(([, specifier]) => specifier ?? [])
/** A declaration file and every one it leads to. */
const declarations = (file: string, seen = new Set<string>()) => {
  if (seen.has(file)) return seen
  seen.add(file)
  for (const specifier of importsOf(file).filter((one) => one.startsWith('.'))) {
    const path = join(dirname(file), specifier.replace(/\.js$/, ''))
    for (const next of [`${path}.d.ts`, `${path}/index.d.ts`]) if (existsSync(next)) declarations(next, seen)
  }
  return seen
}
// Every declaration an app without Effect can meet: what the other entries lead to, and Svelte's, which are no entries of ours.
const plainTypes = new Set(
  [
    ...entrypoints()
      .filter(({ subpath, types }) => !(EFFECT.includes(subpath) && subpath.endsWith('/effect')) && existsSync(types))
      .map(({ types }) => types.replace('./', '')),
    ...new Bun.Glob('dist/**/svelte/*.d.ts').scanSync(),
  ].flatMap((file) => [...declarations(file)]),
)
for (const file of new Bun.Glob('dist/**/*.{js,ts,svelte}').scanSync()) {
  if (file.endsWith('.d.ts') ? !plainTypes.has(file) : effectFiles.has(file)) continue
  if (importsOf(file).some(file.endsWith('.d.ts') ? namesEffect : isEffect))
    problems.push(`${file}: imports Effect, which only server entries may`)
}

// kit/search/react: its two files, with the production JSX runtime.
for (const file of ['dist/search/react/index.js', 'dist/search/react/SearchPanel.js']) {
  const code = existsSync(file) ? readFileSync(file, 'utf8') : ''
  if (!code.includes('react/jsx-runtime') || code.includes('react/jsx-dev-runtime'))
    problems.push(`${file} is missing or not a production build`)
  for (const [, specifier] of code.matchAll(/(?:\bfrom|\bimport\()\s*['"]([^'"]+)['"]/g))
    if (packageOf(specifier!) !== 'react' && !existsSync(join('dist/search/react', specifier!)))
      problems.push(`${file}: imports ${specifier}`)
}

// kit/admin: the production JSX runtime, the components it promises, and a stylesheet scoped to the admin.
if (existsSync('dist/admin.js')) {
  if (readFileSync('dist/admin.js', 'utf8').includes('react/jsx-dev-runtime')) problems.push('./admin uses the development JSX runtime')
  // A computed path, like the loop above: CI type-checks before it builds.
  const adminJs = '../dist/admin.js'
  const admin = (await import(adminJs)) as Record<string, unknown>
  for (const name of ['AdminShell', 'Sidebar', 'Dock', 'PageHeader', 'Button', 'DataTable', 'PageSize', 'ThemeToggle', 'icons'])
    if (!(name in admin)) problems.push(`./admin doesn't export ${name}`)
}
// kit/admin/frame: the same, with its list page and toasts beside it.
if (existsSync('dist/admin/frame.js')) {
  if (readFileSync('dist/admin/frame.js', 'utf8').includes('react/jsx-dev-runtime'))
    problems.push('./admin/frame uses the development JSX runtime')
  const frameJs = '../dist/admin/frame.js'
  const frame = (await import(frameJs)) as Record<string, unknown>
  for (const name of ['AdminFrame', 'AdminSearch', 'PageHeader', 'ResourceIndex', 'FilterBar', 'parseListQuery', 'useAdminToast'])
    if (!(name in frame)) problems.push(`./admin/frame doesn't export ${name}`)
}
// kit/account: the production JSX runtime, and the components every app's pages are built from.
if (existsSync('dist/account.js')) {
  for (const file of ['dist/account.js', 'dist/account/native.js'])
    if (existsSync(file) && readFileSync(file, 'utf8').includes('react/jsx-dev-runtime'))
      problems.push(`${file} uses the development JSX runtime`)
  const accountJs = '../dist/account.js'
  const account = (await import(accountJs)) as Record<string, unknown>
  for (const name of ['AccountRoot', 'SignInPanel', 'SignUpPanel', 'AccountPage', 'accountTextEn'])
    if (!(name in account)) problems.push(`./account doesn't export ${name}`)
}

// kit/shell/native and kit/products/native: the production JSX runtime (React Native doesn't load in Bun, so their exports are checked by the type build).
for (const file of ['dist/shell/native.js', 'dist/products/native.js'])
  if (existsSync(file) && readFileSync(file, 'utf8').includes('react/jsx-dev-runtime'))
    problems.push(`${file} uses the development JSX runtime`)

// Each stylesheet stays inside its module: tokens on its root, classes with its prefix, nothing global.
for (const [module, prefix] of [
  ['admin', 'ja'],
  ['account', 'jac'],
] as const) {
  const path = `dist/${module}/styles.css`
  if (!existsSync(path)) {
    problems.push(`${path} is missing (bun run build)`)
    continue
  }
  const css = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const scoped = new RegExp(`(\\.${prefix}-|^from$|^to$|^\\d+%$)`)
  for (const [, selector] of css.matchAll(/(?:^|[{};])\s*([^\s{};@][^{};]*)\{/g))
    for (const part of topLevelParts(selector!))
      if (part && !scoped.test(part)) problems.push(`${module}/styles.css: "${part}" isn't scoped to ${module} (.${prefix}-…)`)
}

// kit/search/svelte, kit/update/svelte and kit/theme/svelte: published as written. Every import names a file that is there, or Svelte.
for (const path of [
  ...['index.js', 'index.d.ts', 'props.d.ts', 'SearchBox.svelte', 'SearchPanel.svelte'].map((name) => `dist/search/svelte/${name}`),
  ...['index.js', 'index.d.ts', 'props.d.ts', 'UpdateNote.svelte'].map((name) => `dist/update/svelte/${name}`),
  ...['index.js', 'index.d.ts', 'props.d.ts', 'ThemeSwitch.svelte'].map((name) => `dist/theme/svelte/${name}`),
]) {
  if (!existsSync(path)) {
    problems.push(`${path} is missing (bun run build)`)
    continue
  }
  for (const [, type, specifier] of readFileSync(path, 'utf8').matchAll(/\bimport?(\s+type\b)?[^'\n]*?'([^']+)'/g)) {
    if (!specifier!.startsWith('.')) {
      if (packageOf(specifier!) !== 'svelte') problems.push(`${path}: imports ${specifier}, which it may not`)
      continue
    }
    const file = join(dirname(path), specifier!)
    const found = [file, ...(type ? [file.replace(/\.js$/, '.d.ts'), `${file}.d.ts`] : [])].some((one) => existsSync(one))
    if (!found) problems.push(`${path}: ${specifier} is not in the package`)
  }
}

// kit/tokens and kit/ui: the stylesheets an app imports, and what they may contain.
for (const path of [
  'dist/tokens.css',
  'dist/tokens/tailwind.css',
  'dist/tokens/themes/neutral.css',
  'dist/tokens/themes/admin.css',
  'dist/ui/core.css',
  'dist/ui/share-icons.svg',
])
  if (!existsSync(path)) problems.push(`${path} is missing (bun run build)`)
for (const path of ['dist/tokens.css', 'dist/tokens/themes/neutral.css', 'dist/tokens/themes/admin.css'].filter((file) =>
  existsSync(file),
)) {
  const css = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const roots = /^(:root\b|\[data-density="compact"\]$|\[data-kit-theme="admin"\])/
  for (const [, selector] of css.matchAll(/(?:^|[{};])\s*([^\s{};@][^{};]*)\{/g))
    for (const part of topLevelParts(selector!)) if (part && !roots.test(part)) problems.push(`${path}: "${part}" isn't a token root`)
  for (const [, property] of css.matchAll(/[{;]\s*([\w-]+)\s*:/g))
    if (!property!.startsWith('--') && property !== 'color-scheme') problems.push(`${path}: sets ${property}, which is not a token`)
}
for (const sheet of [
  'dist/ui/core.css',
  'dist/ui/overlays.css',
  'dist/ui/patterns.css',
  'dist/admin/frame.css',
  'dist/admin/list.css',
  'dist/search.css',
  'dist/update.css',
  'dist/theme.css',
]) {
  if (!existsSync(sheet)) {
    problems.push(`${sheet} is missing (bun run build)`)
    continue
  }
  const css = readFileSync(sheet, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  for (const [, selector] of css.matchAll(/(?:^|[{};])\s*([^\s{};@][^{};]*)\{/g)) {
    const part = selector!.trim()
    if (/^(from|to|\d+%)$/.test(part)) continue
    // The list's own named transition: a pseudo-element of the page, which :where() can't hold.
    if (/^::view-transition-(old|new)\(admin-rows\)$/.test(part)) continue
    if (!part.startsWith(':where(') || !part.includes('data-slot'))
      problems.push(`${sheet}: "${part}" doesn't target a data-slot inside :where()`)
  }
}
if (existsSync('dist/ui.js')) {
  const code = readFileSync('dist/ui.js', 'utf8')
  if (code.includes('react/jsx-dev-runtime')) problems.push('./ui uses the development JSX runtime')
  if (/@ui-sdk\//.test(code)) problems.push('./ui imports @ui-sdk: the core components must not carry a behaviour library')
  const uiJs = '../dist/ui.js'
  const ui = (await import(uiJs)) as Record<string, unknown>
  for (const name of [
    'Button',
    'Badge',
    'Chip',
    'Card',
    'Avatar',
    'Field',
    'Input',
    'Checkbox',
    'Switch',
    'NativeSelect',
    'Alert',
    'Empty',
    'Skeleton',
    'Spinner',
    'Dialog',
    'AlertDialog',
    'ConfirmDialog',
    'Drawer',
    'DialogClose',
    'Rail',
    'RailTrack',
    'RailArrows',
    'Poster',
    'ShareButtons',
    'AdSlot',
    'uiTextEn',
    'uiTextFr',
    'uiTextEs',
    'uiTextHt',
  ])
    if (!(name in ui)) problems.push(`./ui doesn't export ${name}`)
}
if (existsSync('dist/tokens.js')) {
  const tokensJs = '../dist/tokens.js'
  const tokens = (await import(tokensJs)) as Record<string, unknown>
  for (const name of ['themeCss', 'scaleCss', 'nativeTheme', 'checkTheme', 'neutralTheme', 'adminTheme', 'COLOR_TOKENS'])
    if (!(name in tokens)) problems.push(`./tokens doesn't export ${name}`)
}

/** A selector list's parts, split on commas outside parentheses (":where(a, b)" stays whole). */
function topLevelParts(selector: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i]
    if (char === '(') depth++
    else if (char === ')') depth--
    else if (char === ',' && depth === 0) {
      parts.push(selector.slice(start, i).trim())
      start = i + 1
    }
  }
  parts.push(selector.slice(start).trim())
  return parts
}

const dependencies = Object.keys(pkg.dependencies)
if (dependencies.join() !== 'jose') problems.push(`dependencies must be jose alone, not: ${dependencies.join(', ')}`)
const peers: Record<string, string> = pkg.peerDependencies
const peerMeta: Record<string, { optional?: boolean }> = pkg.peerDependenciesMeta
for (const name of OPTIONAL_PEERS) {
  if (!peers[name]) problems.push(`${name} is not a peer dependency`)
  if (peerMeta[name]?.optional !== true) problems.push(`${name} is not an optional peer dependency (peerDependenciesMeta)`)
}
for (const name of Object.keys(peers)) if (!OPTIONAL_PEERS.includes(name)) problems.push(`unexpected peer dependency ${name}`)

// What the tarball would hold, from Bun's own packer (`packed <size> <path>` lines).
const pack = Bun.spawnSync(['bun', 'pm', 'pack', '--dry-run', '--ignore-scripts'], { stdout: 'pipe', stderr: 'pipe' })
if (pack.exitCode !== 0) problems.push(`bun pm pack failed: ${pack.stderr.toString().trim()}`)
const files = [...pack.stdout.toString().matchAll(/^packed\s+\S+\s+(\S+)$/gm)].map((match) => match[1]!)
if (files.length === 0) problems.push('bun pm pack listed no files')
const publishable =
  /^(dist\/([\w-]+\/)*[\w.-]+\.(js|d\.ts)|dist\/(admin|account)\/styles\.css|dist\/admin\/(frame|list)\.css|dist\/tokens\.css|dist\/tokens\/(tailwind|themes\/(neutral|admin))\.css|dist\/ui\/(core|overlays|patterns)\.css|dist\/ui\/share-icons\.svg|dist\/search\.css|dist\/search\/svelte\/Search(Box|Panel)\.svelte|dist\/update\.css|dist\/update\/svelte\/UpdateNote\.svelte|dist\/theme\.css|dist\/theme\/svelte\/ThemeSwitch\.svelte|README\.md|CHANGELOG\.md|LICENSE|package\.json)$/
for (const file of files) if (!publishable.test(file)) problems.push(`the tarball would include ${file}`)

const forbidden: [RegExp, string][] = [
  [/(?<![\w-])(?!example-team\b)[a-z0-9-]+\.cloudflareaccess\.com/g, 'an Access team domain'],
  [/\b[0-9a-f]{64}\b|\b[0-9a-f]{32}\b/g, 'a 32- or 64-character hex ID'],
  [/[\w.+-]+@(?!example\.com\b)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}\b/gi, 'an email address outside example.com'],
]
for (const file of files.filter((path) => /\.(js|ts|css|md|json)$/.test(path))) {
  const text = readFileSync(file, 'utf8')
  for (const [pattern, what] of forbidden)
    for (const match of text.matchAll(pattern)) problems.push(`${file} contains ${what}: ${match[0]}`)
}

if (problems.length) {
  for (const problem of problems) console.error(`✗ ${problem}`)
  process.exit(1)
}
console.log(`✓ ${files.length} files to publish: ${files.join(', ')}`)
