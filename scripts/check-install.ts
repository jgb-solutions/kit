/**
 * Installs the packed package into empty projects and checks, after `bun run build`, in CI:
 * 1. without any optional peer dependency (no Better Auth, oRPC, React or Effect): kit/i18n, kit/auth/rules and
 *    kit/auth/expo load and type-check; then, with Effect alone, kit/access does;
 * 2. tree-shaking: an app bundle that imports kit/access and kit/auth/rules holds no admin or React
 *    code (the namespaces are separate files, nothing shared);
 * 3. with React alone: kit/admin loads, renders on the server without React warnings, ships its
 *    stylesheet (kit/admin/styles.css) and type-checks.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pkg from '../package.json'

const STANDALONE = ['auth/rules', 'auth/browser', 'auth/versions', 'auth/address-text', 'auth/expo', 'db', 'log', 'i18n'] as const

const run = (cmd: string[], cwd: string) => {
  const result = Bun.spawnSync(cmd, { cwd, stdout: 'pipe', stderr: 'pipe' })
  if (result.exitCode !== 0) {
    console.error(`✗ ${cmd.join(' ')}\n${result.stdout.toString()}${result.stderr.toString()}`)
    process.exit(1)
  }
  return result.stdout.toString()
}

const dir = mkdtempSync(join(tmpdir(), 'kit-install-'))
try {
  const packed = run(['bun', 'pm', 'pack', '--ignore-scripts', '--destination', dir], process.cwd())
  const tarball = packed.match(/\S+\.tgz/)?.[0]
  if (!tarball) throw new Error(`bun pm pack gave no tarball:\n${packed}`)
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'kit-install-check', private: true, type: 'module' }))
  run(['bun', 'add', join(dir, tarball.split('/').pop()!)], dir)
  run(['bun', 'add', '-d', 'typescript@6.0.3'], dir)

  const installed = run(['bun', 'pm', 'ls'], dir)
  for (const peer of ['better-auth', '@better-auth/passkey', '@orpc/server', 'react', 'react-dom', 'effect'])
    if (installed.includes(`${peer}@`)) throw new Error(`${peer} was installed, but it should be optional`)

  const writeCheck = (subs: readonly string[]) => {
    const imports = subs.map((sub, i) => `import * as m${i} from '@jgb-solutions/kit/${sub}'`).join('\n')
    const uses = subs.map((sub, i) => `if (Object.keys(m${i}).length === 0) throw new Error('${sub} exports nothing')`).join('\n')
    writeFileSync(join(dir, 'check.ts'), `${imports}\n${uses}\nconsole.log('loaded')\n`)
  }
  writeCheck(STANDALONE)
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        module: 'esnext',
        moduleResolution: 'bundler',
        target: 'es2022',
        lib: ['es2022', 'dom'],
        noEmit: true,
        skipLibCheck: false,
        types: [],
      },
      include: ['check.ts'],
    }),
  )
  run(['bun', 'check.ts'], dir)
  run(['bunx', 'tsc', '-p', 'tsconfig.json'], dir)
  console.log(
    `✓ ${STANDALONE.map((sub) => `kit/${sub}`).join(', ')} load and type-check without Better Auth, oRPC, React or Effect installed`,
  )
  run(['bun', 'add', `effect@${pkg.peerDependencies.effect}`], dir)
  writeCheck(['access'])
  run(['bun', 'check.ts'], dir)
  run(['bunx', 'tsc', '-p', 'tsconfig.json'], dir)
  console.log('✓ kit/access loads and type-checks with Effect alone')

  // 2. Tree-shaking: a bundle of an app that uses kit/access and kit/auth/rules.
  writeFileSync(
    join(dir, 'app.ts'),
    `import * as access from '@jgb-solutions/kit/access'\nimport * as rules from '@jgb-solutions/kit/auth/rules'\nconsole.log(Object.keys(access).length + Object.keys(rules).length)\n`,
  )
  const bundled = await Bun.build({ entrypoints: [join(dir, 'app.ts')], target: 'browser', minify: true })
  if (!bundled.success) throw new Error(`the app bundle failed: ${bundled.logs.join('\n')}`)
  const code = (await Promise.all(bundled.outputs.map((output) => output.text()))).join('\n')
  for (const marker of ['ja-root', 'AdminShell', 'react', 'createElement', 'jsx'])
    if (code.includes(marker)) throw new Error(`an app using kit/access and kit/auth/rules bundles "${marker}" (admin or React code)`)
  console.log(`✓ an app bundle with kit/access and kit/auth/rules holds no admin or React code (${(code.length / 1024).toFixed(1)} KB)`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}

// 3. kit/admin with React alone.
const ADMIN_CHECK = `import { renderToString } from 'react-dom/server'
import * as admin from '@jgb-solutions/kit/admin'
import { AdminShell, BarChart, Button, DataTable, LineChart, PageHeader, PageSize, icons } from '@jgb-solutions/kit/admin'
import { recentSearches, SEARCH_TEXT_EN } from '@jgb-solutions/kit/search'
import { SearchBox } from '@jgb-solutions/kit/search/react'

const css = await Bun.file(Bun.resolveSync('@jgb-solutions/kit/admin/styles.css', import.meta.dir)).text()
if (!css.includes('.ja-root')) throw new Error('admin/styles.css has no .ja-root')

const problems: unknown[] = []
console.error = (...args: unknown[]) => problems.push(args.join(' '))
const html = renderToString(
  <AdminShell
    app={{ name: 'Check', mark: 'C' }}
    nav={[{ items: [
      { key: 'home', label: 'Home', href: '/', icon: <icons.home />, current: true },
      { key: 'users', label: 'Users', href: '/users', icon: <icons.users />, count: 3 },
    ] }]}
    user={{ name: 'Ada Lovelace', role: 'Admin' }}
  >
    <PageHeader title="Check" />
    <Button>Save</Button>
    <DataTable
      label="People"
      columns={[{ key: 'name', header: 'Name', cell: (row: { name: string }) => row.name, sort: {} }]}
      rows={[{ name: 'Ada' }]}
      rowKey={(row) => row.name}
      sort={{ key: 'name', direction: 'asc' }}
      onSortChange={() => {}}
    />
    <PageSize value={50} onChange={() => {}} />
    <LineChart data={[{ label: 'a', value: 1 }, { label: 'b', value: 3 }]} label="Line" />
    <BarChart labels={['a', 'b']} series={[{ label: 'x', values: [1, 2] }]} label="Bars" />
  </AdminShell>,
)
const search = renderToString(
  <SearchBox
    load={async (query) => ({ groups: [{ kind: 'song', rows: [{ id: '1', name: query }] }] })}
    text={SEARCH_TEXT_EN}
    action="/search"
    searchHref={(q) => '/search?q=' + q}
    rowHref={(item) => item.id}
    rowKey={(item) => item.id}
    row={(item) => item.name.toUpperCase()}
    go={() => {}}
    query="halo"
    recent={recentSearches({ key: 'x' })}
  />,
)
if (!search.includes('role="combobox"') || !search.includes('value="halo"')) throw new Error('the search box is missing parts: ' + search)
if (problems.length > 0) throw new Error('React warned while rendering:\\n' + problems.join('\\n'))
if (!html.includes('ja-root') || !html.includes('<table') || !html.includes('aria-sort="ascending"')) throw new Error('the render is missing parts')
console.log(Object.keys(admin).length + ' exports')
`

const adminDir = mkdtempSync(join(tmpdir(), 'kit-admin-install-'))
try {
  const packed = run(['bun', 'pm', 'pack', '--ignore-scripts', '--destination', adminDir], process.cwd())
  const tarball = packed.match(/\S+\.tgz/)?.[0]
  if (!tarball) throw new Error(`bun pm pack gave no tarball:\n${packed}`)
  writeFileSync(join(adminDir, 'package.json'), JSON.stringify({ name: 'kit-admin-install-check', private: true, type: 'module' }))
  run(['bun', 'add', join(adminDir, tarball.split('/').pop()!), 'react@19', 'react-dom@19'], adminDir)
  run(['bun', 'add', '-d', 'typescript@6.0.3', '@types/react@19', '@types/react-dom@19', '@types/bun'], adminDir)
  writeFileSync(join(adminDir, 'check.tsx'), ADMIN_CHECK)
  writeFileSync(
    join(adminDir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        module: 'esnext',
        moduleResolution: 'bundler',
        target: 'es2022',
        lib: ['es2022', 'dom'],
        jsx: 'react-jsx',
        noEmit: true,
        skipLibCheck: false,
        types: ['bun'],
      },
      include: ['check.tsx'],
    }),
  )
  const loaded = run(['bun', 'check.tsx'], adminDir).trim()
  run(['bunx', 'tsc', '-p', 'tsconfig.json'], adminDir)
  console.log(`✓ kit/admin and kit/search/react install with React alone, render without warnings and type-check (${loaded})`)
} finally {
  rmSync(adminDir, { recursive: true, force: true })
}

// 4. kit/search/svelte with Svelte alone: it compiles, renders on a server, and its types say what a snippet gets.
const svelteDir = mkdtempSync(join(tmpdir(), 'kit-svelte-install-'))
try {
  const packed = run(['bun', 'pm', 'pack', '--ignore-scripts', '--destination', svelteDir], process.cwd())
  const tarball = packed.match(/\S+\.tgz/)?.[0]
  if (!tarball) throw new Error(`bun pm pack gave no tarball:\n${packed}`)
  writeFileSync(join(svelteDir, 'package.json'), JSON.stringify({ name: 'kit-svelte-install-check', private: true, type: 'module' }))
  // The oldest Svelte the peer range allows, so the range stays true.
  run(['bun', 'add', join(svelteDir, tarball.split('/').pop()!), 'svelte@5.40.0'], svelteDir)
  run(['bun', 'add', '-d', 'typescript@6.0.3', 'svelte-check@4.8.2'], svelteDir)
  writeFileSync(
    join(svelteDir, 'App.svelte'),
    `<script lang="ts">
  import { recentSearches, SEARCH_TEXT_EN } from '@jgb-solutions/kit/search'
  import { SearchBox } from '@jgb-solutions/kit/search/svelte'
  type Item = { id: string; name: string }
  const load = async (query: string) => ({ groups: [{ kind: 'song', rows: [{ id: '1', name: query }] satisfies Item[] }] })
</script>
<SearchBox {load} text={SEARCH_TEXT_EN} action="/search" searchHref={(q) => '/search?q=' + q} rowHref={(item) => item.id} rowKey={(item) => item.id} go={() => {}} query="halo" recent={recentSearches({ key: 'x' })}>
  {#snippet row(item)}{item.name.toUpperCase()}{/snippet}
</SearchBox>
`,
  )
  writeFileSync(
    join(svelteDir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        module: 'esnext',
        moduleResolution: 'bundler',
        target: 'es2022',
        lib: ['es2022', 'dom'],
        noEmit: true,
        types: [],
      },
      include: ['App.svelte'],
    }),
  )
  console.log(
    run(['bunx', '--bun', 'svelte-check', '--tsconfig', './tsconfig.json', '--fail-on-warnings'], svelteDir).trim().split('\n').pop(),
  )
  // Compiled by that Svelte, not the kit's own.
  writeFileSync(
    join(svelteDir, 'render.ts'),
    `import { compile } from 'svelte/compiler'
import { plugin } from 'bun'
plugin({ name: 'svelte', setup(build) {
  build.onLoad({ filter: /\\.svelte$/ }, async ({ path }) => ({ contents: compile(await Bun.file(path).text(), { filename: path, generate: 'server' }).js.code, loader: 'js' }))
} })
const { render } = await import('svelte/server')
const { body } = render((await import('./App.svelte')).default)
if (!body.includes('role="combobox"') || !body.includes('value="halo"')) throw new Error('the render is missing parts: ' + body)
`,
  )
  run(['bun', 'render.ts'], svelteDir)
  console.log('✓ kit/search/svelte compiles, renders and type-checks with Svelte 5.40 alone')
} finally {
  rmSync(svelteDir, { recursive: true, force: true })
}
