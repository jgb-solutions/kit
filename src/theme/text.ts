/** The switch's words: one name per button, and one for the three together. */
export interface ThemeText {
  label: string
  light: string
  dark: string
  system: string
}

export const THEME_TEXT_EN: ThemeText = { label: 'Colours', light: 'Light', dark: 'Dark', system: 'Same as this device' }
export const THEME_TEXT_FR: ThemeText = { label: 'Couleurs', light: 'Clair', dark: 'Sombre', system: 'Comme cet appareil' }
export const THEME_TEXT_ES: ThemeText = { label: 'Colores', light: 'Claro', dark: 'Oscuro', system: 'Igual que este dispositivo' }
export const THEME_TEXT = { en: THEME_TEXT_EN, fr: THEME_TEXT_FR, es: THEME_TEXT_ES }
