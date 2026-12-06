/**
 * The same theme for React Native: colours as hex (React Native doesn't read oklch), and the scales
 * as plain numbers. One theme object per app drives the website (themeCss) and the app (this).
 */
import { parseColor, toHex } from './color'
import {
  COLOR_TOKENS,
  CONTROL,
  DEFAULT_RADIUS,
  DURATION,
  fillPalette,
  FONT_SIZES,
  HIT_MIN,
  RADIUS_SCALE,
  SPACE,
  type ColorToken,
  type Theme,
} from './contract'

export type NativeTheme = {
  scheme: 'light' | 'dark'
  colors: Record<ColorToken, string>
  radius: { chip: number; control: number; card: number; sheet: number; pill: number }
  space: typeof SPACE
  fontSize: { [K in keyof typeof FONT_SIZES]: number }
  lineHeight: { [K in keyof typeof FONT_SIZES]: number }
  control: typeof CONTROL
  hitMin: number
  duration: typeof DURATION
  headingWeight: number
}

/** A theme's values for one scheme. Falls back to the scheme the theme has when it has only one. */
export function nativeTheme(theme: Theme, scheme: 'light' | 'dark'): NativeTheme {
  const used = theme[scheme] ? scheme : scheme === 'light' ? 'dark' : 'light'
  const input = theme[used]
  if (!input) throw new Error(`The "${theme.name}" theme has neither light nor dark colours.`)
  const palette = fillPalette(input)
  const colors = {} as Record<ColorToken, string>
  for (const token of COLOR_TOKENS) {
    const parsed = parseColor(palette[token])
    if (!parsed) throw new Error(`${theme.name} (${used}): ${token} is "${palette[token]}", not an oklch() or hex colour`)
    colors[token] = toHex(parsed)
  }
  const radius = theme.radius ?? DEFAULT_RADIUS
  const sizes = Object.entries(FONT_SIZES) as [keyof typeof FONT_SIZES, readonly [number, number]][]
  return {
    scheme: used,
    colors,
    radius: {
      chip: Math.round(radius * RADIUS_SCALE.chip),
      control: radius,
      card: Math.round(radius * RADIUS_SCALE.card),
      sheet: Math.round(radius * RADIUS_SCALE.sheet),
      pill: 999,
    },
    space: SPACE,
    fontSize: Object.fromEntries(sizes.map(([name, [size]]) => [name, size])) as NativeTheme['fontSize'],
    lineHeight: Object.fromEntries(sizes.map(([name, [, line]]) => [name, line])) as NativeTheme['lineHeight'],
    control: CONTROL,
    hitMin: HIT_MIN,
    duration: DURATION,
    headingWeight: theme.headingWeight ?? 700,
  }
}
