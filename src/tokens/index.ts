/**
 * kit/tokens: the design tokens every app, the admin and the Expo apps share.
 *
 * - `Theme` is one app's face as a typed object; `themeCss(theme)` writes the website's CSS variables
 *   and `nativeTheme(theme, scheme)` gives React Native the same values.
 * - `checkTheme(theme)` is the WCAG 2.2 AA contrast check a theme passes before it ships.
 * - `neutralTheme` and `adminTheme` are the two themes the kit ships as CSS files too
 *   (`@jgb-solutions/kit/tokens/themes/neutral.css`, `…/admin.css`), next to the fixed scales
 *   (`@jgb-solutions/kit/tokens.css`) and the Tailwind mapping (`…/tokens/tailwind.css`).
 *
 * No imports and no runtime APIs: it runs in browsers, Workers, Bun and Hermes.
 */
export { checkTheme, type ThemeReport } from './check'
export { contrast, distance, mix, parseColor, toHex, type Rgb } from './color'
export {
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
  SOFT_FILL_PERCENT,
  SOFT_TEXT_PERCENT,
  SPACE,
  type ColorToken,
  type Palette,
  type PaletteInput,
  type Theme,
} from './contract'
export { scaleCss, themeCss } from './css'
export { nativeTheme, type NativeTheme } from './native'
export { ADMIN_THEME_SCOPE, adminTheme, neutralTheme } from './themes'
