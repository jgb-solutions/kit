import type { AccountTheme } from '../src/account'

/**
 * Two app looks for the review screenshots: Nightcast (dark, oklch colours, system fonts, 12px
 * buttons) and a made-up light app, "Tidepool" (teal, Bricolage and Figtree, pill buttons).
 */
export const THEMES = {
  nightcast: {
    scheme: 'dark',
    name: 'Nightcast',
    theme: {
      brand: 'oklch(56% 0.21 28)',
      brandInk: 'oklch(99% 0 0)',
      brandText: 'oklch(72% 0.17 28)',
      page: 'oklch(15% 0.008 285)',
      surface: 'oklch(20% 0.01 285)',
      raised: 'oklch(25% 0.012 285)',
      line: 'oklch(30% 0.012 285)',
      fieldLine: 'color-mix(in oklab, oklch(95% 0.004 285) 25%, transparent)',
      ink: 'oklch(95% 0.004 285)',
      muted: 'oklch(74% 0.012 285)',
      focus: 'oklch(56% 0.21 28)',
    },
  },
  tidepool: {
    scheme: 'light',
    name: 'Tidepool',
    theme: {
      brand: '#0f766e',
      brandText: '#0b5f58',
      page: '#eef5f3',
      line: '#d3e3df',
      radiusCard: '22px',
      radiusButton: '999px',
      fontDisplay: "'Bricolage Grotesque', Figtree, ui-sans-serif, system-ui, sans-serif",
      fontBody: 'Figtree, ui-sans-serif, system-ui, sans-serif',
    },
  },
} as const satisfies Record<string, { scheme: 'light' | 'dark'; name: string; theme: AccountTheme }>

export type ThemeName = keyof typeof THEMES
export const themeOf = (value: string | null): ThemeName => (value === 'tidepool' ? 'tidepool' : 'nightcast')
