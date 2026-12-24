import { useSyncExternalStore } from 'react'
import { THEME_ICONS, THEMES, type SiteTheme, type ThemeText } from '../../theme'

export interface ThemeSwitchProps {
  theme: SiteTheme
  text: ThemeText
  className?: string | undefined
}

/** Light, dark, device: three buttons. Their look: `kit/theme.css`, or your own. */
export function ThemeSwitch({ theme, text, className }: ThemeSwitchProps) {
  const now = useSyncExternalStore(theme.subscribe, theme.get, () => 'system')
  return (
    <div role="group" aria-label={text.label} data-slot="theme-switch" className={className}>
      {THEMES.map((option) => (
        <button
          key={option}
          type="button"
          data-slot="theme-option"
          data-option={option}
          aria-pressed={option === now}
          aria-label={text[option]}
          title={text[option]}
          onClick={() => theme.set(option)}
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={THEME_ICONS[option]} />
          </svg>
        </button>
      ))}
    </div>
  )
}
