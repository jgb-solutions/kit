/**
 * Where the nav lives at each width (admin-patterns, patterns 1 and 10): a fixed left column on wide
 * screens, a drawer behind the menu button below the breakpoint.
 */

/** Below this width (CSS px) the nav is a drawer. Draft 3's best guess, to measure in the reference admin. */
export const NAV_DRAWER_BELOW = 1040

/** The left column's width (CSS px). To measure. */
export const NAV_WIDTH = 240

export type FrameMode = 'sidebar' | 'drawer'

export function frameMode(width: number): FrameMode {
  return width < NAV_DRAWER_BELOW ? 'drawer' : 'sidebar'
}

/** The media query for `frameMode(width) === 'sidebar'`, for CSS and `matchMedia`. */
export const SIDEBAR_QUERY = `(min-width: ${NAV_DRAWER_BELOW}px)`

export type DrawerEvent =
  | 'menu' // the menu button
  | 'close' // the close button, the scrim, Esc
  | 'navigated' // a nav item was chosen, or the page changed
  | 'wide' // the window grew past the breakpoint: the nav is a column again

/** Whether the phone and tablet drawer is open after `event`. */
export function drawerOpen(open: boolean, event: DrawerEvent): boolean {
  switch (event) {
    case 'menu':
      return !open
    case 'close':
    case 'navigated':
    case 'wide':
      return false
  }
}
