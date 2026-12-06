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
]
for (const [path, budget] of FILES) {
  if (!existsSync(path)) {
    problems.push(`${path} is missing (bun run build)`)
    continue
  }
  rows.push({ what: path, size: gzipSync(await Bun.file(path).bytes()).length, budget })
}

/** What an app's bundle gains from an import: minified and gzipped, React left out (the app already has it). */
async function cost(what: string, source: string, budget: number) {
  const dir = mkdtempSync(join(tmpdir(), 'kit-size-'))
  try {
    await Bun.write(join(dir, 'entry.ts'), source)
    const result = await Bun.build({
      entrypoints: [join(dir, 'entry.ts')],
      minify: true,
      target: 'browser',
      format: 'esm',
      external: ['react', 'react-dom', 'react/jsx-runtime'],
      define: { 'process.env.NODE_ENV': '"production"' },
    })
    if (!result.success) {
      problems.push(`${what}: didn't bundle: ${result.logs.map((log) => log.message).join('; ')}`)
      return
    }
    const code = await result.outputs[0]!.text()
    if (/@ui-sdk\//.test(code)) problems.push(`${what}: pulls in @ui-sdk, which must stay out of the first load`)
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
await cost('kit/ui: every core component', `import * as all from ${ui}; globalThis.__keep = Object.values(all)`, 6 * 1024)
await cost(
  'kit/tokens: nativeTheme + a theme',
  `import { nativeTheme, neutralTheme } from ${tokens}; globalThis.__keep = [nativeTheme, neutralTheme]`,
  3 * 1024,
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
