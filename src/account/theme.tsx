import type { CSSProperties, ReactNode } from 'react'
import { inkOn } from '../admin/contrast'

/**
 * What an app may change: colours, fonts and radius. The layout, order and wording rules are the
 * kit's, the same in every app. Any colour CSS reads works; give hex colours where the kit should
 * pick a readable text colour for you (`brandInk`).
 */
export type AccountTheme = {
  brand?: string
  /** Text on the brand colour: white or the ink, whichever reads better, when not given. */
  brandInk?: string
  /** Brand-coloured text on cards (links, focus). */
  brandText?: string
  page?: string
  surface?: string
  raised?: string
  line?: string
  fieldLine?: string
  ink?: string
  muted?: string
  good?: string
  warn?: string
  bad?: string
  info?: string
  badFill?: string
  badInk?: string
  focus?: string
  radiusCard?: string
  radiusControl?: string
  /** '12px' (rounded) or '999px' (pills). */
  radiusButton?: string
  fontDisplay?: string
  fontBody?: string
}

const VARS: Record<keyof AccountTheme, string> = {
  brand: '--jac-brand',
  brandInk: '--jac-brand-ink',
  brandText: '--jac-brand-text',
  page: '--jac-page',
  surface: '--jac-surface',
  raised: '--jac-raised',
  line: '--jac-line',
  fieldLine: '--jac-field-line',
  ink: '--jac-ink',
  muted: '--jac-muted',
  good: '--jac-good',
  warn: '--jac-warn',
  bad: '--jac-bad',
  info: '--jac-info',
  badFill: '--jac-bad-fill',
  badInk: '--jac-bad-ink',
  focus: '--jac-focus',
  radiusCard: '--jac-radius-card',
  radiusControl: '--jac-radius-control',
  radiusButton: '--jac-radius-button',
  fontDisplay: '--jac-font-display',
  fontBody: '--jac-font-body',
}

/**
 * A token's value is a colour, a length or a font list: it can't end the declaration, open a block,
 * hold a comment or an escape, or load anything (url(), image-set(), @import).
 */
const SAFE = /^[^;{}<>\\\n\r@!]*$/
const LOADS = /url\(|image-set\(|image\(|expression\(|\/\*/i

/** The theme as CSS variables, for an element's `style` (AccountRoot does this). */
export function accountTheme(theme: AccountTheme = {}): CSSProperties {
  const style: Record<string, string> = {}
  for (const [key, value] of Object.entries(theme) as [keyof AccountTheme, string | undefined][]) {
    if (value === undefined || !Object.hasOwn(VARS, key) || !SAFE.test(value) || LOADS.test(value)) continue
    style[VARS[key]] = value
  }
  if (theme.brand && theme.brandInk === undefined && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(theme.brand))
    style['--jac-brand-ink'] = inkOn(theme.brand, '#ffffff', '#17171c')
  return style as CSSProperties
}

export type AccountScheme = 'light' | 'dark' | 'system'

export type AccountRootProps = {
  theme?: AccountTheme
  /** 'system' (the default) follows the device; an app with one look (say, dark only) fixes it. */
  scheme?: AccountScheme
  /** Paint the page colour behind the content (a page of its own; leave off inside the app's layout). */
  fill?: boolean
  className?: string
  children: ReactNode
}

/** The account screens' root: their tokens and scoped styles apply inside it only. */
export function AccountRoot({ theme, scheme = 'system', fill = false, className, children }: AccountRootProps) {
  return (
    <div
      className={className ? `jac-root ${className}` : 'jac-root'}
      data-theme={scheme === 'system' ? undefined : scheme}
      data-fill={fill ? '' : undefined}
      style={accountTheme(theme)}
    >
      {children}
    </div>
  )
}
