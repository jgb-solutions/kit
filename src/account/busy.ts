import { useEffect, useState } from 'react'

/**
 * Whether an action is under way. A panel stays busy when it succeeds, because the page is being left. Back from Google, a browser that
 * kept the page in memory shows it as it was, so it stops being busy then.
 */
export function useBusy() {
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(false)
    }
    window.addEventListener('pageshow', shown)
    return () => window.removeEventListener('pageshow', shown)
  }, [])
  return [busy, setBusy] as const
}
