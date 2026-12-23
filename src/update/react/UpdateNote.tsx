import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Updates, UpdateText } from '../../update'

/** The parts of TanStack Router this uses. */
interface Router {
  load: (...args: never[]) => Promise<void>
  history: { readonly location: { readonly href: string }; replace: (href: string) => void }
}

const withoutPart = (href: string) => href.split('#')[0]!
/** How each site's broken pages find the page before them, if there is one. */
const replaces = new WeakMap<Updates, () => void>()

/** Connects a TanStack router before the app is drawn: `getRouter()` is the place. Does nothing on the server. */
export function connectRouter(router: Router, updates: Updates): void {
  if (typeof window === 'undefined') return
  const { history } = router
  const load = router.load.bind(router)
  /** The last page that was opened: at first the one the server drew, which the router doesn't load again. */
  let shown = history.location.href
  let last = 0
  let opening = false
  updates.opened()
  // Vite's code for a page is gone after a deploy. The router would load the page in full, over a player too: without the
  // file's own error it draws its error component, and UpdateError decides.
  window.addEventListener('vite:preloadError', (event) => {
    if (opening && updates.busy()) event.preventDefault()
  })
  router.load = async (...args) => {
    const { href } = history.location
    const mine = ++last
    // Not the first page, a refresh of the page on screen, or a move inside it.
    if (withoutPart(shown) !== withoutPart(href)) {
      opening = true
      const from = shown
      replaces.set(updates, () => history.replace(from))
      updates.asked()
      await updates.opening(href)
      if (mine !== last) return
    }
    try {
      await load(...args)
    } finally {
      if (mine === last) {
        shown = href
        opening = false
        updates.opened()
      }
    }
  }
}

const never = () => () => {}

export interface UpdateNoteProps {
  updates: Updates
  text: UpdateText
  /** A line of its own, such as `text.sound`, when there is something to say. */
  warning?: string | undefined
  className?: string | undefined
}

/** The note, once in the root layout. Also starts looking for new versions. Its look: `kit/update.css`, or your own. */
export function UpdateNote({ updates, text, warning, className }: UpdateNoteProps) {
  const { note, needed } = useSyncExternalStore(updates.subscribe, updates.state, updates.state)
  useEffect(updates.start, [updates])
  return (
    <div role="status" data-slot="update" className={className}>
      {note && (
        <div data-slot="update-note">
          <svg
            data-slot="update-icon"
            viewBox="0 0 24 24"
            aria-hidden="true"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5" />
          </svg>
          <p data-slot="update-text">
            {needed ? text.needed : text.ready}
            {warning && <small>{warning}</small>}
          </p>
          <button type="button" data-slot="update-button" onClick={updates.update}>
            {text.update}
          </button>
          <button type="button" data-slot="update-close" aria-label={text.close} onClick={updates.close}>
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.25"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      )}
    </div>
  )
}

/** Around the site's error page: shows it only when a new version isn't the answer. */
export function UpdateError({ updates, children }: { updates: Updates; children: ReactNode }) {
  // A page the server drew with its error shows it, there and here: only one that breaks in the browser waits.
  const [asking, setAsking] = useState(
    useSyncExternalStore(
      never,
      () => true,
      () => false,
    ),
  )
  useEffect(() => {
    let here = true
    void updates.broke(location.href, replaces.get(updates)).then(async (answer) => {
      // A load that was cancelled leaves the error to show.
      if (answer === 'loading') await updates.opening(location.href)
      if (here && answer !== 'back') setAsking(false)
    })
    return () => void (here = false)
  }, [updates])
  return asking ? null : children
}
