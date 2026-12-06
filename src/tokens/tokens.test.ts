import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import {
  adminTheme,
  checkTheme,
  COLOR_TOKENS,
  contrast,
  cssVar,
  fillPalette,
  mix,
  nativeTheme,
  neutralTheme,
  parseColor,
  scaleCss,
  themeCss,
  toHex,
  type Theme,
} from './index'
import { TAILWIND_OWNED } from './contract'

const hex = (color: string) => toHex(parseColor(color)!)

describe('colour maths', () => {
  test('reads oklch and hex, and writes hex', () => {
    expect(hex('oklch(100% 0 0)')).toBe('#ffffff')
    expect(hex('oklch(0% 0 0)')).toBe('#000000')
    expect(hex('oklch(62.8% 0.2577 29.23)')).toBe('#ff0000')
    expect(hex('oklch(0.628 0.2577 29.23)')).toBe('#ff0000')
    expect(hex('#0af')).toBe('#00aaff')
    expect(hex('oklch(50% 0 0 / 0.5)')).toMatch(/^#[0-9a-f]{6}80$/)
    expect(parseColor('rebeccapurple')).toBeNull()
    expect(parseColor('oklch(50%)')).toBeNull()
  })

  test('contrast follows WCAG 2', () => {
    const [white, black, grey] = ['#ffffff', '#000000', '#767676'].map((color) => parseColor(color)!) as [never, never, never]
    expect(contrast(white, black)).toBeCloseTo(21, 5)
    // #767676 on white is the well-known 4.54:1.
    expect(contrast(grey, white)).toBeCloseTo(4.54, 2)
  })

  test('mixes in oklab like color-mix', () => {
    const [white, black] = [parseColor('#ffffff')!, parseColor('#000000')!]
    expect(toHex(mix(white, 100, black))).toBe('#ffffff')
    expect(toHex(mix(white, 0, black))).toBe('#000000')
    // Half-way between black and white in oklab is L 0.5: #636363.
    expect(toHex(mix(white, 50, black))).toBe('#636363')
  })
})

describe('the contract', () => {
  test('colour names become shadcn-style custom properties', () => {
    expect(cssVar('cardForeground')).toBe('--card-foreground')
    expect(cssVar('chart1')).toBe('--chart-1')
    expect(cssVar('sidebarPrimaryForeground')).toBe('--sidebar-primary-foreground')
  })

  test('optional colours fall back inside the same scheme', () => {
    const palette = fillPalette(neutralTheme.light!)
    expect(palette.popover).toBe(palette.card)
    expect(palette.sidebarRing).toBe(palette.ring)
    expect(Object.keys(palette).sort()).toEqual([...COLOR_TOKENS].sort())
  })

  test('no kit token takes a name Tailwind 4 owns', () => {
    const css = scaleCss() + themeCss(neutralTheme) + themeCss(adminTheme, { scope: '[data-kit-theme="admin"]' })
    const names = [...css.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]!)
    expect(names.length).toBeGreaterThan(100)
    expect(names.filter((name) => TAILWIND_OWNED.test(name))).toEqual([])
  })

  test('the Tailwind mapping covers every colour and only reads kit tokens', () => {
    const mapping = readFileSync(new URL('./tailwind.css', import.meta.url), 'utf8')
    const defined = new Set([...(scaleCss() + themeCss(neutralTheme)).matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]!))
    for (const token of COLOR_TOKENS)
      if (token !== 'elevationColor') expect(mapping).toContain(`--color-${cssVar(token).slice(2)}: var(${cssVar(token)});`)
    for (const [, read] of mapping.matchAll(/var\((--[\w-]+)\)/g)) expect(defined.has(read!)).toBe(true)
  })
})

describe('themes', () => {
  test('the shipped themes pass the contrast check in light and dark', () => {
    for (const theme of [neutralTheme, adminTheme]) expect(checkTheme(theme)).toEqual({ errors: [], warnings: [] })
  })

  test('the check catches weak text, weak edges, unreadable values and see-through colours', () => {
    const light = neutralTheme.light!
    const weak: Theme = {
      name: 'weak',
      light: { ...light, mutedForeground: 'oklch(70% 0 0)', input: 'oklch(92% 0 0)' },
    }
    const { errors } = checkTheme(weak)
    expect(errors.some((line) => line.includes('mutedForeground on background'))).toBe(true)
    expect(errors.some((line) => line.includes('input against background'))).toBe(true)
    const unreadable = checkTheme({ name: 'bad', light: { ...light, overlay: 'tomato' } }).errors
    expect(unreadable).toEqual(['bad (light): overlay is "tomato", not an oklch() or hex colour'])
    const seeThrough = checkTheme({ name: 'glass', light: { ...light, card: 'oklch(100% 0 0 / 0.5)' } }).errors
    expect(seeThrough.some((line) => line.includes('card must be opaque'))).toBe(true)
    expect(checkTheme({ name: 'empty' }).errors).toEqual(['empty: no light and no dark colours'])
  })

  test('a brand that looks like the danger colour gets a warning, not an error', () => {
    const red: Theme = {
      name: 'red',
      light: { ...neutralTheme.light!, primary: 'oklch(50% 0.19 27)', primaryText: 'oklch(46% 0.19 27)', ring: 'oklch(50% 0.19 27)' },
    }
    const report = checkTheme(red)
    expect(report.errors).toEqual([])
    expect(report.warnings).toHaveLength(1)
    expect(report.warnings[0]).toContain('primary and destructive look alike')
  })

  test('a brand as pale as the page gets a warning: its filled buttons need an edge', () => {
    const pale: Theme = {
      name: 'pale',
      light: { ...neutralTheme.light!, primary: 'oklch(84% 0.17 88)', primaryForeground: 'oklch(27% 0.06 60)' },
    }
    const report = checkTheme(pale)
    expect(report.errors).toEqual([])
    expect(report.warnings).toEqual([
      "pale (light): primary is close to the page colour. Give filled buttons an edge in the app's skin (a border or a shadow).",
    ])
  })
})

describe('themeCss', () => {
  test('two schemes: light on the root, dark when forced and under the system setting', () => {
    const css = themeCss(neutralTheme)
    expect(css).toContain(':root {\n  color-scheme: light;')
    expect(css).toContain(':root[data-theme="dark"],\n:root.dark {\n  color-scheme: dark;')
    expect(css).toContain('@media (prefers-color-scheme: dark) {\n  :root:not([data-theme="light"]):not(.light) {')
    expect(css).toContain('--radius: 0.75rem;')
    expect(css).toContain('--radius-control: var(--radius);')
    expect(css).not.toContain('light-dark(')
  })

  test('one scheme: one block', () => {
    const { dark, ...rest } = neutralTheme
    const css = themeCss({ ...rest, name: 'day' })
    expect(css).not.toContain('@media')
    expect(css).not.toContain('data-theme')
    expect(dark).toBeDefined()
    expect(themeCss({ name: 'night', dark: dark! })).toContain('color-scheme: dark;')
  })

  test('a scoped theme restates its radius and shadows on its own root', () => {
    const css = themeCss(adminTheme, { scope: '[data-kit-theme="admin"]' })
    expect(css).toContain('[data-kit-theme="admin"] {\n  color-scheme: light;')
    expect(css).toContain('[data-kit-theme="admin"][data-theme="dark"] {')
    expect(css).toContain('--radius: 0.5rem;')
    expect(css).toContain('--elevation-2:')
    expect(css).not.toContain(':root')
  })

  test('a theme with no colours is refused', () => {
    expect(() => themeCss({ name: 'empty' })).toThrow('neither light nor dark')
  })

  test('nothing that could break out of a declaration, a rule or a <style> element gets into the stylesheet', () => {
    const light = neutralTheme.light!
    const breakout = 'oklch(50% 0 0); } </style><script>alert(1)</script>'
    expect(() => themeCss({ name: 'x', light: { ...light, background: breakout } })).toThrow('not an oklch() or hex colour')
    expect(() => themeCss({ name: 'x', light: { ...light, border: 'red' } })).toThrow('not an oklch() or hex colour')
    expect(() => themeCss({ name: 'x', light, fonts: { body: 'Inter; } body { display: none' } })).toThrow("can't go in a stylesheet")
    expect(() => themeCss({ name: 'x', light, fonts: { display: 'x</style>' } })).toThrow("can't go in a stylesheet")
    expect(() => themeCss({ name: 'x', light, fonts: { code: 'url(https://example.com/f.woff2)' } })).toThrow("can't go in a stylesheet")
    expect(() => themeCss({ name: 'x', light }, { scope: '.a { } </style>' })).toThrow("can't go in a stylesheet")
    expect(() => themeCss({ name: 'x */ </style>', light })).toThrow("A theme's name")
    expect(() => themeCss({ name: 'x', light, radius: Number.NaN })).toThrow('radius must be')
    expect(() => themeCss({ name: 'x', light, headingWeight: 5000 })).toThrow('headingWeight must be')
    // Ordinary font stacks, quotes and commas included, pass.
    const css = themeCss({ name: 'x', light, fonts: { body: '"Inter Variable", Inter, system-ui, sans-serif' } })
    expect(css).toContain('--font-body: "Inter Variable", Inter, system-ui, sans-serif;')
  })

  test('the scales are constants, with compact density and reduced motion', () => {
    const css = scaleCss()
    expect(css).toContain('--font-size-xs: 0.75rem;')
    expect(css).toContain('--hit-min: 2.75rem;')
    expect(css).toContain('[data-density="compact"] {\n  --control-sm: 1.75rem;')
    expect(css).toContain('@media (prefers-reduced-motion: reduce)')
  })
})

describe('nativeTheme', () => {
  test('gives hex colours and plain numbers from the same theme', () => {
    const theme = nativeTheme(adminTheme, 'dark')
    expect(theme.scheme).toBe('dark')
    expect(Object.keys(theme.colors).sort()).toEqual([...COLOR_TOKENS].sort())
    for (const value of Object.values(theme.colors)) expect(value).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/)
    expect(theme.radius).toEqual({ chip: 5, control: 8, card: 11, sheet: 16, pill: 999 })
    expect(theme.fontSize.base).toBe(16)
    expect(theme.hitMin).toBe(44)
  })

  test('falls back to the scheme a one-scheme theme has', () => {
    expect(nativeTheme({ name: 'night', dark: neutralTheme.dark! }, 'light').scheme).toBe('dark')
  })
})
