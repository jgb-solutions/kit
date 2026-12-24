/**
 * kit/theme: light, dark, or the device's own setting, chosen by the person and kept on this device.
 *
 * A choice is `data-theme="light|dark"` on <html>, the attribute kit/tokens already reads. Without a choice there is no
 * attribute, and the site's CSS follows the device. Pages can come from a cache, the same for everyone, so the choice
 * can't be in them: `script` sets the attribute in <head>, before the first paint.
 */
export * from './theme/text'

export const THEMES = ['light', 'dark', 'system'] as const
export type Theme = (typeof THEMES)[number]

/** What each button shows: the paths of a 24 × 24 line icon. */
export const THEME_ICONS: Record<Theme, string> = {
  light:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  dark: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z',
  system: 'M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 20h8M12 16v4',
}

export interface SiteTheme {
  /** For an inline <script> in <head>, before the stylesheets. The same text for a key in one version of the kit, so a CSP can name its hash. */
  readonly script: string
  /** The choice now. 'system' on the server. */
  get: () => Theme
  /** Changes the page at once, and keeps the choice. */
  set: (theme: Theme) => void
  /** Calls back when the choice changes, in another tab too. Returns the way to stop. */
  subscribe: (changed: () => void) => () => void
}

const chosen = (value: unknown): value is 'light' | 'dark' => value === 'light' || value === 'dark'

/** One per site. `key` is the name the choice is kept under in localStorage, such as `my-site:theme`. */
export function siteTheme({ key }: { key: string }): SiteTheme {
  // It goes into a script as it is.
  if (!/^[\w:.-]+$/.test(key)) throw new Error('kit/theme: a key has letters, digits and _ : . - only')
  const listeners = new Set<() => void>()
  const bars = new Map<HTMLMetaElement, string>()

  const get = (): Theme => {
    if (typeof document === 'undefined') return 'system'
    const now = document.documentElement.dataset['theme']
    return chosen(now) ? now : 'system'
  }
  /** The colour of the browser's own bar: its <meta> tags ask the device, so a choice has to answer for them. */
  function paintBar(theme: Theme) {
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"][media]'))
      if (!bars.has(meta) && meta.media.includes('prefers-color-scheme')) bars.set(meta, meta.media)
    for (const [meta, media] of bars) meta.media = theme === 'system' ? media : media.includes(theme) ? 'all' : 'not all'
  }
  function apply(theme: Theme) {
    if (theme === 'system') delete document.documentElement.dataset['theme']
    else document.documentElement.dataset['theme'] = theme
    paintBar(theme)
    for (const listener of [...listeners]) listener()
  }
  /** What this device keeps now, after another tab or another page changed it. */
  function follow() {
    let kept: string | null
    try {
      kept = localStorage.getItem(key)
    } catch {
      return
    }
    apply(chosen(kept) ? kept : 'system')
  }
  // No key: everything was cleared, here or in sessionStorage.
  const onStorage = (event: StorageEvent) => void ((event.key === key || event.key === null) && follow())
  // Back to a page the browser had put aside whole: its script in <head> doesn't run again.
  const onShow = (event: PageTransitionEvent) => void (event.persisted && follow())

  return {
    script: `try{let t=localStorage.getItem("${key}");if(t=="light"||t=="dark")document.documentElement.dataset.theme=t}catch{}`,
    get,
    set(theme) {
      try {
        if (theme === 'system') localStorage.removeItem(key)
        else localStorage.setItem(key, theme)
      } catch {
        // Storage is blocked: the choice lasts as long as the page.
      }
      apply(theme)
    },
    subscribe(changed) {
      if (!listeners.size) {
        addEventListener('storage', onStorage)
        addEventListener('pageshow', onShow)
        paintBar(get())
      }
      listeners.add(changed)
      return () => {
        listeners.delete(changed)
        if (listeners.size) return
        removeEventListener('storage', onStorage)
        removeEventListener('pageshow', onShow)
      }
    },
  }
}
