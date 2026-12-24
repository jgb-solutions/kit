export { default as UpdateNote } from './UpdateNote.svelte'

/** What connectNavigation knows about a site's page changes, for pageBroke. */
const sites = new WeakMap()

/** Where update.ts notes the step in the tab's history that it loads in full. */
const STEP = 'kit-update:step'

/**
 * Back, pressed after that load and before SvelteKit started: the browser changes the address, but nobody hears it, and the
 * page before it stays on screen. So the page at that address is loaded in full too.
 */
function catchUp(site) {
  const now = window.navigation?.currentEntry?.index
  try {
    const loaded = sessionStorage.getItem(STEP)
    sessionStorage.removeItem(STEP)
    // A page that changes its own address stays at this step, or adds one.
    // Anything but a reload, where the browser says: it opened the page before it by itself, and the note is an old one.
    const type = performance.getEntriesByType('navigation')[0]?.type
    if (type && type !== 'reload') return
    if (loaded === null || now === undefined || now >= Number(loaded) || site.asked || !navigator.onLine) return
    // Back again before that one has started
    sessionStorage.setItem(STEP, now)
  } catch {
    return
  }
  location.reload()
}

/** For the root layout's script. Does nothing on the server. */
export function connectNavigation(updates, { beforeNavigate, onNavigate, afterNavigate, goto, navigating, updated }) {
  if (typeof window === 'undefined') return
  const first = !sites.has(updates)
  if (first) {
    // SvelteKit loads a page in full by itself when its data or code fails and a new version is out. Not over a player.
    const check = updated.check
    updated.check = async () => {
      const newer = await check()
      if (!newer || !updates.busy()) return newer
      void updates.answered('another')
      return false
    }
  }
  const site = { goto, navigating, shown: null, from: null, asked: false }
  sites.set(updates, site)

  beforeNavigate(({ to, willUnload }) => {
    if (willUnload || !to) return
    site.asked = true
    site.from = site.shown
    updates.asked()
  })
  // After the data and before the drawing.
  onNavigate(async ({ from, to }) => {
    if (!to || (from && from.url.pathname === to.url.pathname && from.url.search === to.url.search)) return
    await updates.opening(to.url.href)
    if (updated.current) await updates.answered('another')
  })
  afterNavigate(({ from, to }) => {
    // By then SvelteKit listens for steps back itself.
    if (first && !from) setTimeout(() => catchUp(site), 0)
    site.shown = to && to.url
    updates.opened()
  })
}

/** For `handleError` in hooks.client: true when the error needs no report. */
export async function pageBroke(updates, url) {
  const site = sites.get(updates)
  if (!site || !url) return false
  const drawn = url.href === location.href
  // A page fetched ahead, for a link under the pointer: nobody is looking at it.
  if (!drawn && site.navigating.to?.url.href !== url.href) return false
  let kept
  const answer = await updates.broke(
    url.href,
    (site.from || undefined) &&
      (() => {
        const open = () => site.goto(site.from, { replaceState: true, noScroll: true, keepFocus: true })
        // Drawn already: SvelteKit draws nothing over it, not even the page before it, until this has answered.
        if (drawn) setTimeout(open, 0)
        // Its data or code failed, and the page before it is still there: opening that one ends this page change.
        else kept = open()
      }),
    drawn,
  )
  await kept
  // A load that was cancelled leaves the error to show.
  if (answer === 'loading') await updates.opening(url.href)
  return answer === 'back'
}
