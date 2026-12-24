import type { SiteTheme, ThemeText } from '../../theme'

export interface ThemeSwitchProps {
  theme: SiteTheme
  text: ThemeText
  class?: string | undefined
}
