import { createRoot } from 'react-dom/client'
import { scaleCss, themeCss } from '../src/tokens'
import { Chip } from '../src/ui'
import { OverlayButtons } from './overlay-openers'
import { LOOK_NAMES, lookOf, LOOKS } from './ui-themes'

/**
 * The playground's /overlays page: the overlay openers (overlay-openers.tsx) in one theme.
 * `?theme=`, `?scheme=light|dark`.
 */
const params = new URLSearchParams(location.search)
const name = lookOf(params.get('theme'))
const look = LOOKS[name]
const scheme = params.get('scheme') === 'dark' ? 'dark' : params.get('scheme') === 'light' ? 'light' : null

function Page() {
  return (
    <main className="demo-page">
      <header className="demo-top">
        <div>
          <h1>Overlays</h1>
          <p>
            Each button is plain HTML from the first paint. Its overlay loads when the browser is idle, or when you reach for the button.
          </p>
        </div>
        <nav className="demo-nav" aria-label="Themes">
          {LOOK_NAMES.map((key) => (
            <Chip key={key} selected={key === name} render={<a href={`/overlays?theme=${key}`} />}>
              {LOOKS[key].label}
            </Chip>
          ))}
        </nav>
      </header>
      <OverlayButtons />
    </main>
  )
}

const style = document.createElement('style')
style.textContent = [scaleCss(), themeCss(look.theme), look.skin ?? ''].join('\n')
document.head.append(style)
if (scheme) document.documentElement.dataset.theme = scheme
if (name === 'admin') document.documentElement.dataset.density = 'compact'
createRoot(document.getElementById('root')!).render(<Page />)
