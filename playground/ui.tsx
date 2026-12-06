import { createRoot } from 'react-dom/client'
import { configure, Gallery, specimenCss, Themes } from './specimens'

/**
 * kit/ui on kit/tokens, for development, the E2E tests and the review screenshots.
 * `?theme=neutral|admin|nightcast|tidepool|marigold`, `?scheme=light|dark` (when the theme has both),
 * `?lang=en|fr|es|ht`, `?long=1` (every label 40% longer, to find layouts that break in translation),
 * `?view=themes` (all five side by side, each a scoped theme).
 */
const params = new URLSearchParams(location.search)
const { name, scheme, lang } = configure({
  theme: params.get('theme'),
  scheme: params.get('scheme') === 'dark' ? 'dark' : params.get('scheme') === 'light' ? 'light' : null,
  lang: params.get('lang'),
  long: params.get('long') === '1',
  query: location.search,
})
const themes = params.get('view') === 'themes'
const style = document.createElement('style')
// The scales, then one theme for the page; the themes view adds each theme again, scoped to its column.
style.textContent = specimenCss({ theme: name, scoped: themes })
document.head.append(style)
if (scheme) document.documentElement.dataset.theme = scheme
if (name === 'admin') document.documentElement.dataset.density = 'compact'
document.documentElement.lang = lang
createRoot(document.getElementById('root')!).render(themes ? <Themes /> : <Gallery />)
