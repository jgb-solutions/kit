/**
 * Counts what switches the type checker off: `any`, casts (`as X`; `as const`, `as unknown` and `satisfies` are safe), `!`, and @ts- comments.
 * Each file of src/ may hold as many as LEFT says, and a file that isn't there none. The numbers only go down: a file with fewer
 * than its number fails too, until the number is lowered here. Tests and generated files aren't counted.
 *   bun scripts/check-casts.ts           the check, in CI
 *   bun scripts/check-casts.ts --list    where each one is
 */
import ts from 'typescript'

/** How many were left on 2026-12-24, before the first module moved to Effect (docs/EFFECT.md). */
const LEFT: Record<string, number> = {
  'src/account/AccountPage.tsx': 1,
  'src/account/Address.tsx': 1,
  'src/account/theme.tsx': 2,
  'src/admin-next/list/FilterBar.tsx': 1,
  'src/admin-next/list/ResourceIndex.tsx': 4,
  'src/admin/blocks/DataTable.tsx': 1,
  'src/admin/blocks/LineChart.tsx': 8,
  'src/admin/blocks/Pagination.tsx': 2,
  'src/admin/blocks/Tile.tsx': 1,
  'src/admin/contrast.ts': 2,
  'src/admin/forms/People.tsx': 1,
  'src/admin/shell/AdminShell.tsx': 1,
  'src/admin/ui/Avatar.tsx': 6,
  'src/auth.ts': 3,
  'src/auth/address-in-use.ts': 4,
  'src/auth/browser.ts': 1,
  'src/auth/recent-passkey.ts': 2,
  'src/auth/server.ts': 1,
  'src/auth/usernames.ts': 9,
  'src/products/feed.ts': 1,
  'src/search/box.ts': 1,
  'src/search/react/SearchBox.tsx': 1,
  'src/search/recent.ts': 2,
  'src/shell/native/search.tsx': 1,
  'src/shell/text.ts': 1,
  'src/testing/checks.ts': 1,
  'src/tokens/check.ts': 2,
  'src/tokens/color.ts': 3,
  'src/tokens/contract.ts': 3,
  'src/tokens/css.ts': 1,
  'src/tokens/native.ts': 4,
  'src/ui/ad.tsx': 1,
  'src/ui/display.tsx': 3,
  'src/ui/lazy.tsx': 3,
  'src/ui/render.tsx': 3,
  'src/update.ts': 2,
  'src/update/react/UpdateNote.tsx': 2,
}

const list = process.argv.includes('--list')
const problems: string[] = []
const found: Record<string, number> = {}

for (const file of [...new Bun.Glob('src/**/*.{ts,tsx}').scanSync()].sort()) {
  if (/\.test\.tsx?$|\/gen\/|\.d\.ts$/.test(file)) continue
  const text = await Bun.file(file).text()
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const at: { line: number; what: string }[] = []
  const add = (node: ts.Node, what: string) => at.push({ line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, what })
  const visit = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) add(node, 'any')
    else if (ts.isAsExpression(node) && !['const', 'unknown'].includes(node.type.getText())) add(node.type, `as ${node.type.getText()}`)
    else if (ts.isTypeAssertionExpression(node)) add(node, 'a <cast>')
    else if (ts.isNonNullExpression(node)) add(node, '!')
    ts.forEachChild(node, visit)
  }
  visit(source)
  for (const [i, line] of text.split('\n').entries())
    if (/@ts-(ignore|expect-error|nocheck)\b/.test(line)) at.push({ line: i + 1, what: '@ts-' })
  if (at.length) found[file] = at.length
  if (list) for (const { line, what } of at) console.log(`${file}:${line}  ${what.replaceAll(/\s+/g, ' ').slice(0, 80)}`)
}

for (const file of new Set([...Object.keys(found), ...Object.keys(LEFT)])) {
  const [now, most] = [found[file] ?? 0, LEFT[file] ?? 0]
  if (now > most) problems.push(`${file}: ${now} casts, any or !, and ${most} are allowed`)
  if (now < most) problems.push(`${file}: only ${now} left. Lower its number in scripts/check-casts.ts from ${most}`)
}
if (problems.length) {
  console.error(problems.map((problem) => `✗ ${problem}`).join('\n'))
  process.exit(1)
}
console.log(`✓ ${Object.values(found).reduce((sum, n) => sum + n, 0)} casts, any or ! in ${Object.keys(found).length} files, none new`)
