/**
 * The token contract: which colours a theme sets, under which CSS names, and the fixed scales every
 * theme shares. Colours follow shadcn's names (a surface and its `-foreground`); the scales use
 * names Tailwind 4 doesn't own on `:root` (it owns `--color-*`, `--text-*`, `--radius-sm`…, `--font-sans`,
 * `--shadow-*`, `--ease-*`), so the kit and an app's Tailwind never overwrite each other.
 */

/** Every colour of a theme, in one scheme. */
export const COLOR_TOKENS = [
  'background',
  'foreground',
  'card',
  'cardForeground',
  'popover',
  'popoverForeground',
  'primary',
  'primaryForeground',
  'primaryText',
  'secondary',
  'secondaryForeground',
  'muted',
  'mutedForeground',
  'accent',
  'accentForeground',
  'destructive',
  'destructiveForeground',
  'destructiveSolid',
  'destructiveSolidForeground',
  'success',
  'successForeground',
  'warning',
  'warningForeground',
  'info',
  'infoForeground',
  'border',
  'input',
  'ring',
  'overlay',
  'elevationColor',
  'chart1',
  'chart2',
  'chart3',
  'chart4',
  'chart5',
  'sidebar',
  'sidebarForeground',
  'sidebarPrimary',
  'sidebarPrimaryForeground',
  'sidebarAccent',
  'sidebarAccentForeground',
  'sidebarBorder',
  'sidebarRing',
] as const
export type ColorToken = (typeof COLOR_TOKENS)[number]

/** The colours a theme may leave out: each falls back to another colour of the same scheme. */
const FALLBACKS = {
  // The fill of a solid delete button. A dark theme's `destructive` is a light red (it must read as text),
  // which makes a weak button: such a theme sets a stronger fill here.
  destructiveSolid: 'destructive',
  destructiveSolidForeground: 'destructiveForeground',
  popover: 'card',
  popoverForeground: 'cardForeground',
  chart1: 'primary',
  chart2: 'info',
  chart3: 'success',
  chart4: 'warning',
  chart5: 'destructive',
  sidebar: 'card',
  sidebarForeground: 'cardForeground',
  sidebarPrimary: 'primary',
  sidebarPrimaryForeground: 'primaryForeground',
  sidebarAccent: 'accent',
  sidebarAccentForeground: 'accentForeground',
  sidebarBorder: 'border',
  sidebarRing: 'ring',
} as const satisfies Partial<Record<ColorToken, ColorToken>>
type OptionalColor = keyof typeof FALLBACKS

/** One scheme's colours, complete. Values are `oklch(…)` or hex. */
export type Palette = Record<ColorToken, string>
/** One scheme's colours as a theme writes them: popover, chart and sidebar colours are optional. */
export type PaletteInput = Omit<Palette, OptionalColor> & Partial<Pick<Palette, OptionalColor>>

/**
 * A theme: one app's face. Light, dark or both; one radius; its fonts. The website's CSS
 * (`themeCss`) and the app's colours (`nativeTheme`) both come from this one object.
 */
export type Theme = {
  /** A short name for messages ("nightcast"). */
  name: string
  light?: PaletteInput
  dark?: PaletteInput
  /** The one radius an app sets, in px: buttons and inputs use it, chips, cards and sheets derive from it. 12 by default. */
  radius?: number
  /** Font stacks, as CSS `font-family` values. The system stack by default. */
  fonts?: { body?: string; display?: string; code?: string }
  /** The weight of headings: 700 by default. */
  headingWeight?: number
}

export function fillPalette(input: PaletteInput): Palette {
  const palette = { ...input } as Record<string, string>
  for (const [token, fallback] of Object.entries(FALLBACKS)) palette[token] ??= palette[fallback]!
  return palette as Palette
}

/** `cardForeground` → `--card-foreground`, `chart1` → `--chart-1`. */
export function cssVar(token: ColorToken): string {
  return `--${token.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`).replace(/(\d)$/, '-$1')}`
}

/** A status tint, the same in the stylesheet and in the contrast check: the fill is this much of the colour over the surface. */
export const SOFT_FILL_PERCENT = 16
/** …and its text is this much of the colour, the rest the surface's own text colour. */
export const SOFT_TEXT_PERCENT = 45

export const DEFAULT_RADIUS = 12
export const SYSTEM_FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
export const SYSTEM_MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace'

/** Font sizes and their line heights, in px. 12 is the floor; 16 keeps iOS from zooming into fields. */
export const FONT_SIZES = {
  xs: [12, 16],
  sm: [14, 20],
  base: [16, 24],
  lg: [18, 28],
  xl: [20, 28],
  '2xl': [24, 32],
  '3xl': [30, 36],
} as const satisfies Record<string, readonly [number, number]>

/** Spacing in px, on a 4 px step. The names match Tailwind's scale (`gap-4` is `--space-4`). */
export const SPACE = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64, 20: 80 } as const

/** Control heights in px, and the smallest touch target. */
export const CONTROL = { sm: 32, md: 40, lg: 48 } as const
export const CONTROL_COMPACT = { sm: 28, md: 32, lg: 40 } as const
export const HIT_MIN = 44

/** What each radius is, as a multiple of the theme's one radius. */
export const RADIUS_SCALE = { chip: 2 / 3, control: 1, card: 4 / 3, sheet: 2 } as const

/** Motion: durations in ms and the two easings. */
export const DURATION = { fast: 100, base: 150, popover: 200, sheet: 300 } as const
export const EASING = { out: 'cubic-bezier(0.2, 0.8, 0.2, 1)', in: 'cubic-bezier(0.4, 0, 1, 1)' } as const

/** Custom-property prefixes Tailwind 4 owns on `:root`. A kit token never starts with one. */
export const TAILWIND_OWNED =
  /^--(color|text|font-weight|tracking|leading|breakpoint|container|spacing|shadow|inset-shadow|drop-shadow|blur|perspective|aspect|ease|animate|default)-|^--(spacing|font-sans|font-serif|font-mono|radius-(xs|sm|md|lg|xl|2xl|3xl|4xl))$/
