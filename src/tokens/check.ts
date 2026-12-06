/**
 * The contrast check every theme passes before it ships (WCAG 2.2 AA): text at 4.5:1, control
 * borders, focus rings and state fills at 3:1, and the status tints the stylesheet mixes.
 * It also says when the brand and the danger colour look alike, so delete never looks like the main action.
 */
import { contrast, distance, mix, parseColor, type Rgb } from './color'
import { COLOR_TOKENS, fillPalette, SOFT_FILL_PERCENT, SOFT_TEXT_PERCENT, type ColorToken, type Theme } from './contract'

/** Text on its surface: 4.5:1. */
const TEXT_PAIRS: readonly (readonly [ColorToken, ColorToken])[] = [
  ['foreground', 'background'],
  ['foreground', 'muted'],
  ['cardForeground', 'card'],
  ['popoverForeground', 'popover'],
  ['primaryForeground', 'primary'],
  ['secondaryForeground', 'secondary'],
  ['accentForeground', 'accent'],
  ['mutedForeground', 'background'],
  ['mutedForeground', 'card'],
  ['mutedForeground', 'muted'],
  ['primaryText', 'background'],
  ['primaryText', 'card'],
  ['destructive', 'background'],
  ['destructive', 'card'],
  ['destructiveForeground', 'destructive'],
  ['destructiveSolidForeground', 'destructiveSolid'],
  ['success', 'background'],
  ['success', 'card'],
  ['successForeground', 'success'],
  ['warning', 'background'],
  ['warning', 'card'],
  ['warningForeground', 'warning'],
  ['info', 'background'],
  ['info', 'card'],
  ['infoForeground', 'info'],
  ['sidebarForeground', 'sidebar'],
  ['sidebarPrimaryForeground', 'sidebarPrimary'],
  ['sidebarAccentForeground', 'sidebarAccent'],
]
/** Control borders, focus rings and state fills against what's around them: 3:1. */
const EDGE_PAIRS: readonly (readonly [ColorToken, ColorToken])[] = [
  ['input', 'background'],
  ['input', 'card'],
  ['ring', 'background'],
  ['ring', 'card'],
  ['sidebarRing', 'sidebar'],
]
/** Colours the stylesheet turns into tints: badges and alerts (status), avatars (chart). */
const STATUS: readonly ColorToken[] = [
  'destructive',
  'success',
  'warning',
  'info',
  'primary',
  'chart1',
  'chart2',
  'chart3',
  'chart4',
  'chart5',
]
const SURFACES: readonly ColorToken[] = ['background', 'card']
const TEXT_ON: Record<string, ColorToken> = { background: 'foreground', card: 'cardForeground' }

export type ThemeReport = {
  /** What must be fixed before the theme ships. */
  errors: string[]
  /** What to know: fine to ship. */
  warnings: string[]
}

/** Checks one theme, each scheme it has. */
export function checkTheme(theme: Theme): ThemeReport {
  const report: ThemeReport = { errors: [], warnings: [] }
  if (!theme.light && !theme.dark) report.errors.push(`${theme.name}: no light and no dark colours`)
  for (const scheme of ['light', 'dark'] as const) {
    const input = theme[scheme]
    if (!input) continue
    const palette = fillPalette(input)
    const at = `${theme.name} (${scheme})`
    const colour = {} as Record<ColorToken, Rgb>
    let readable = true
    for (const token of COLOR_TOKENS) {
      const parsed = parseColor(palette[token] ?? '')
      if (!parsed) {
        report.errors.push(`${at}: ${token} is "${palette[token]}", not an oklch() or hex colour`)
        readable = false
      } else colour[token] = parsed
    }
    if (!readable) continue
    for (const token of COLOR_TOKENS)
      if (token !== 'overlay' && colour[token].a < 1) report.errors.push(`${at}: ${token} must be opaque (only overlay may be see-through)`)
    const need = (label: string, a: Rgb, b: Rgb, min: number) => {
      const ratio = contrast(a, b)
      if (ratio < min) report.errors.push(`${at}: ${label} is ${ratio.toFixed(2)}:1, needs ${min}:1`)
    }
    for (const [text, surface] of TEXT_PAIRS) need(`${text} on ${surface}`, colour[text], colour[surface], 4.5)
    for (const [edge, surface] of EDGE_PAIRS) need(`${edge} against ${surface}`, colour[edge], colour[surface], 3)
    // The tints, mixed exactly as the stylesheet mixes them.
    for (const status of STATUS)
      for (const surface of SURFACES) {
        const fill = mix(colour[status], SOFT_FILL_PERCENT, colour[surface])
        const text = mix(colour[status], SOFT_TEXT_PERCENT, colour[TEXT_ON[surface]!])
        need(`${status} tint text on its tint over ${surface}`, text, fill, 4.5)
      }
    // The outline delete button's hover: the danger colour on a 12% tint of itself.
    for (const surface of SURFACES)
      need(`destructive on its hover tint over ${surface}`, colour.destructive, mix(colour.destructive, 12, colour[surface]), 4.5)
    // An alert's border, 30% of its tone, is decoration: the tint and the title carry the message.
    // A pale brand on a pale page (or a dark one on a dark page). Checked boxes and switches are still clear:
    // they keep their `input` border and show a tick or thumb in the brand's text colour.
    if (Math.min(contrast(colour.primary, colour.background), contrast(colour.primary, colour.card)) < 3)
      report.warnings.push(
        `${at}: primary is close to the page colour. Give filled buttons an edge in the app's skin (a border or a shadow).`,
      )
    if (Math.min(distance(colour.primary, colour.destructive), distance(colour.primary, colour.destructiveSolid)) < 0.12)
      report.warnings.push(
        `${at}: primary and destructive look alike. Destructive buttons stay outline; a solid one belongs only in a confirm dialog.`,
      )
  }
  return report
}
