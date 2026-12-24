import { siteTheme } from '../../src/theme'

export const site = siteTheme({ key: 'playground:theme' })
export interface PageProps {
  language: 'en' | 'fr' | 'es'
}
