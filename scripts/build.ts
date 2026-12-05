/**
 * Builds the package: one ESM file per subpath export (dist/<name>.js), their type declarations
 * (tsc, tsconfig.build.json), and the stylesheets of kit/admin and kit/account (dist/<module>/styles.css,
 * from src/<module>/styles/*.css in name order). Dependencies stay external, so the app's bundler dedupes them.
 */
import { readdirSync, rmSync } from 'node:fs'
import { entrypoints } from './entrypoints'

rmSync('dist', { recursive: true, force: true })

const result = await Bun.build({
  entrypoints: entrypoints().map((entry) => entry.source),
  outdir: 'dist',
  root: 'src',
  format: 'esm',
  // Runtime-neutral: Web Crypto and fetch only, so Bun, Node and Cloudflare Workers all run it.
  target: 'browser',
  packages: 'external',
  splitting: false,
  minify: false,
  sourcemap: 'none',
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

const types = Bun.spawnSync(['bunx', 'tsc', '-p', 'tsconfig.build.json'], { stdout: 'inherit', stderr: 'inherit' })
if (types.exitCode !== 0) process.exit(types.exitCode ?? 1)
console.log(`Built ${result.outputs.length} module(s) and their types in dist/.`)
