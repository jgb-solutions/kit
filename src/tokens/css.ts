/**
 * The stylesheets, written from the same data the tests and the native theme read:
 * `scaleCss()` is the fixed scales (dist/tokens.css), `themeCss(theme)` is one theme's file.
 * A page loads the scales and exactly one theme for its root; `scope` puts a second theme on a
 * part of the page (the admin inside an app with another look).
 */
import { parseColor } from './color'
import {
  COLOR_TOKENS,
  CONTROL,
  CONTROL_COMPACT,
  cssVar,
  DEFAULT_RADIUS,
  DURATION,
  EASING,
  fillPalette,
  FONT_SIZES,
  HIT_MIN,
  RADIUS_SCALE,
  SPACE,
  SYSTEM_FONT,
  SYSTEM_MONO,
  type PaletteInput,
  type Theme,
} from './contract'

const rem = (px: number) => `${px / 16}rem`
const block = (selector: string, lines: string[]) => `${selector} {\n${lines.map((line) => `  ${line}`).join('\n')}\n}`

/** The scales every theme shares: type, spacing, control sizes and motion. */
export function scaleCss(): string {
  const root = [
    ...Object.entries(FONT_SIZES).flatMap(([name, [size, line]]) => [
      `--font-size-${name}: ${rem(size)};`,
      `--line-height-${name}: ${rem(line)};`,
    ]),
    '--font-size-display: clamp(2.25rem, 1.2rem + 4.5vw, 4.5rem);',
    '--line-height-display: 1.05;',
    ...Object.entries(SPACE).map(([name, px]) => `--space-${name}: ${rem(px)};`),
    ...Object.entries(CONTROL).map(([name, px]) => `--control-${name}: ${rem(px)};`),
    `--hit-min: ${rem(HIT_MIN)};`,
    ...Object.entries(DURATION).map(([name, ms]) => `--duration-${name}: ${ms}ms;`),
    ...Object.entries(EASING).map(([name, curve]) => `--easing-${name}: ${curve};`),
  ]
  const compact = Object.entries(CONTROL_COMPACT).map(([name, px]) => `--control-${name}: ${rem(px)};`)
  // Reduced motion: moves become instant; a component may still fade.
  const still = Object.keys(DURATION).map((name) => `--duration-${name}: 1ms;`)
  return [
    '/* @jgb-solutions/kit/tokens.css: the fixed scales. Written by scripts/build.ts from src/tokens; load one theme file with it. */',
    block(':root', root),
    block('[data-density="compact"]', compact),
    `@media (prefers-reduced-motion: reduce) {\n${block(':root', still).replace(/^/gm, '  ')}\n}`,
    '',
  ].join('\n')
}

/**
 * A theme's values go into a stylesheet as they are, so each is checked first: a colour must be one
 * the kit reads, and a font stack or a scope can't hold anything that would end a declaration, a rule
 * or a `<style>` element. A theme is the app's own data, never a visitor's; this keeps a mistake (or a
 * theme built from stored settings) from becoming CSS or HTML injection.
 */
function safe(what: string, value: string): string {
  if (/[;{}<>\\]|\/\*|\burl\(|@import/i.test(value)) throw new Error(`${what} can't go in a stylesheet: ${JSON.stringify(value)}`)
  return value
}

function colours(theme: Theme, input: PaletteInput, scheme: 'light' | 'dark'): string[] {
  const palette = fillPalette(input)
  return [
    `color-scheme: ${scheme};`,
    ...COLOR_TOKENS.map((token) => {
      if (!parseColor(palette[token] ?? ''))
        throw new Error(`${theme.name} (${scheme}): ${token} is ${JSON.stringify(palette[token])}, not an oklch() or hex colour`)
      return `${cssVar(token)}: ${palette[token]};`
    }),
  ]
}

/** What a theme sets besides colours. Derived values are restated here so a scoped theme's own radius and shadow colour reach them. */
function shape(theme: Theme): string[] {
  const radius = theme.radius ?? DEFAULT_RADIUS
  const weight = theme.headingWeight ?? 700
  if (!Number.isFinite(radius) || radius < 0 || radius > 64) throw new Error(`${theme.name}: radius must be 0 to 64 px, not ${radius}`)
  if (!Number.isFinite(weight) || weight < 100 || weight > 1000)
    throw new Error(`${theme.name}: headingWeight must be 100 to 1000, not ${weight}`)
  const font = (kind: 'body' | 'display' | 'code', fallback: string) =>
    safe(`${theme.name}: the ${kind} font`, theme.fonts?.[kind] ?? fallback)
  const shadow = (percent: number) => `color-mix(in oklab, var(--elevation-color) ${percent}%, transparent)`
  return [
    `--radius: ${rem(radius)};`,
    ...Object.entries(RADIUS_SCALE).map(
      ([name, factor]) => `--radius-${name}: ${factor === 1 ? 'var(--radius)' : `calc(var(--radius) * ${+factor.toFixed(4)})`};`,
    ),
    '--radius-pill: 999px;',
    `--elevation-1: 0 1px 2px ${shadow(8)};`,
    `--elevation-2: 0 8px 24px -8px ${shadow(18)}, 0 1px 2px ${shadow(8)};`,
    `--elevation-3: 0 24px 64px -16px ${shadow(28)}, 0 2px 6px ${shadow(10)};`,
    `--font-body: ${font('body', SYSTEM_FONT)};`,
    `--font-display: ${font('display', 'var(--font-body)')};`,
    `--font-code: ${font('code', SYSTEM_MONO)};`,
    `--heading-weight: ${weight};`,
  ]
}

/**
 * One theme as CSS. With both schemes: light by default, dark under `data-theme="dark"` (or the
 * `dark` class on the root) and under the system's dark mode unless `data-theme="light"` is set.
 * With one scheme: one block. `scope` is a selector for a part of the page (`[data-kit-theme="admin"]`).
 * Throws on a value that isn't a colour the kit reads, or that could not sit safely in a stylesheet.
 */
export function themeCss(theme: Theme, options: { scope?: string } = {}): string {
  if (!/^[\w-]{1,40}$/.test(theme.name))
    throw new Error(`A theme's name is letters, digits, "-" and "_" (40 at most), not ${JSON.stringify(theme.name)}`)
  const root = options.scope === undefined ? ':root' : safe('the scope', options.scope)
  const header = `/* The "${theme.name}" theme, written by @jgb-solutions/kit/tokens (themeCss). */`
  const { light, dark } = theme
  if (!light && !dark) throw new Error(`The "${theme.name}" theme has neither light nor dark colours.`)
  if (!light || !dark)
    return [header, block(root, [...colours(theme, (light ?? dark)!, light ? 'light' : 'dark'), ...shape(theme)]), ''].join('\n')
  const forcedDark = options.scope ? `${root}[data-theme="dark"]` : `${root}[data-theme="dark"],\n${root}.dark`
  const systemDark = options.scope ? `${root}:not([data-theme="light"])` : `${root}:not([data-theme="light"]):not(.light)`
  return [
    header,
    block(root, [...colours(theme, light, 'light'), ...shape(theme)]),
    block(forcedDark, colours(theme, dark, 'dark')),
    `@media (prefers-color-scheme: dark) {\n${block(systemDark, colours(theme, dark, 'dark')).replace(/^/gm, '  ')}\n}`,
    '',
  ].join('\n')
}
