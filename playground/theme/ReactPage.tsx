import { THEME_TEXT } from '../../src/theme'
import { ThemeSwitch } from '../../src/theme/react'
import { site, type PageProps } from './site'

export const ReactPage = ({ language }: PageProps) => (
  <main>
    <h1>Colours</h1>
    <ThemeSwitch theme={site} text={THEME_TEXT[language]} />
  </main>
)
