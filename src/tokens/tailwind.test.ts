import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { compile } from 'tailwindcss'

/** Tailwind 4 compiles the mapping, and its utilities read the kit's tokens. */
test('the Tailwind mapping gives token-driven utilities', async () => {
  const mapping = readFileSync(new URL('./tailwind.css', import.meta.url), 'utf8')
  const compiler = await compile(`@import "tailwindcss";\n${mapping}`, {
    base: import.meta.dir,
    loadStylesheet: async (id, base) => {
      if (id !== 'tailwindcss') throw new Error(`unexpected import ${id}`)
      const path = Bun.resolveSync('tailwindcss/index.css', import.meta.dir)
      return { path, base, content: readFileSync(path, 'utf8') }
    },
  })
  const css = compiler.build([
    'bg-primary',
    'text-primary-foreground',
    'text-muted-foreground',
    'border-border',
    'ring-ring',
    'bg-sidebar-accent',
    'rounded-md',
    'rounded-lg',
    'font-sans',
    'font-heading',
  ])
  expect(css).toContain('background-color: var(--primary)')
  expect(css).toContain('color: var(--primary-foreground)')
  expect(css).toContain('color: var(--muted-foreground)')
  expect(css).toContain('border-color: var(--border)')
  expect(css).toContain('--tw-ring-color: var(--ring)')
  expect(css).toContain('background-color: var(--sidebar-accent)')
  expect(css).toContain('border-radius: var(--radius-control)')
  expect(css).toContain('border-radius: var(--radius-card)')
  expect(css).toContain('font-family: var(--font-body)')
  expect(css).toContain('font-family: var(--font-display)')
})
