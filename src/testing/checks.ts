/**
 * kit/testing: checks an app's browser tests run inside the page, so every app holds the same line.
 * Each function is self-contained (nothing from outside its own body), because a test runner sends
 * its source to the browser:
 *
 *   import { checkTouchTargets } from '@jgb-solutions/kit/testing'
 *   const report = await page.evaluate(checkTouchTargets, { within: 'header, main' })
 *   expect(report.small).toEqual([])
 *
 * Run them at a phone size on a touch device profile (so `pointer: coarse` rules apply).
 */

export type TouchTargetOptions = {
  /** Where to look, as a selector list of containers. Default: `header, main`. */
  within?: string
  /** The smallest touch target, in px. Default 44. */
  minTarget?: number
  /** The smallest text, in px. Default 12. */
  minText?: number
  /** Controls to leave out, as a selector (matched with `closest`). Links inside a sentence (`p`) are always left out. */
  ignore?: string
}

export type TouchTargetReport = {
  /** Controls a finger can't reach: under `minTarget` each way. */
  small: string[]
  /** Buttons whose own box answers to a neighbour's wider touch area. */
  covered: string[]
  /** Text under `minText`. */
  tiny: string[]
}

/**
 * Every link, button and field can be reached with a finger, and no text is too small to read.
 * A control counts by its box, or by the touch area a `::before` / `::after` gives it (a positioned
 * control that clips its own overflow counts by its box alone, since it clips that area too).
 */
export function checkTouchTargets(options: TouchTargetOptions = {}): TouchTargetReport {
  const minTarget = options.minTarget ?? 44
  const minText = options.minText ?? 12
  const containers = (options.within ?? 'header, main').split(',').map((part) => part.trim())
  const skip = ['p', '[hidden]', '[inert]', ...(options.ignore ? [options.ignore] : [])].join(', ')

  const shown = (el: Element) => {
    const box = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    // 1 px boxes are screen-reader-only text.
    return box.width > 1 && box.height > 1 && style.visibility !== 'hidden' && style.display !== 'none'
  }
  const name = (el: Element) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)
  const all = (kinds: string) => document.querySelectorAll(containers.map((container) => `${container} :is(${kinds})`).join(', '))

  const small: string[] = []
  for (const el of all('a, button, input, select, summary')) {
    if (!shown(el) || el.closest(skip)) continue
    const box = el.getBoundingClientRect()
    let width = box.width
    let height = box.height
    const own = getComputedStyle(el)
    const clipped = own.overflow !== 'visible' && own.position !== 'static'
    for (const pseudo of clipped ? [] : ['::before', '::after']) {
      const style = getComputedStyle(el, pseudo)
      if (style.content === 'none' || style.position !== 'absolute') continue
      width = Math.max(width, Number.parseFloat(style.width) || 0)
      height = Math.max(height, Number.parseFloat(style.height) || 0)
    }
    if (Math.round(width) < minTarget || Math.round(height) < minTarget)
      small.push(`${el.tagName.toLowerCase()} "${name(el)}" ${Math.round(width)}×${Math.round(height)}`)
  }

  const covered: string[] = []
  for (const el of all('button')) {
    if (!shown(el) || el.closest(skip) || (el as HTMLButtonElement).disabled) continue
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
    const box = el.getBoundingClientRect()
    const midX = box.left + box.width / 2
    const midY = box.top + box.height / 2
    const probes: [number, number][] = [
      [box.left + 2, midY],
      [box.right - 2, midY],
      [midX, box.top + 2],
      [midX, box.bottom - 2],
    ]
    for (const [x, y] of probes) {
      const hit = document.elementFromPoint(x, y)
      if (hit && !el.contains(hit)) {
        covered.push(`"${name(el)}" is covered by ${hit.tagName.toLowerCase()} "${name(hit)}"`)
        break
      }
    }
  }

  const tiny = new Set<string>()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement
    if (!parent || !node.textContent?.trim() || !shown(parent)) continue
    const size = Number.parseFloat(getComputedStyle(parent).fontSize)
    if (size < minText) tiny.add(`"${node.textContent.trim().slice(0, 30)}" ${size}px`)
  }

  return { small: [...new Set(small)], covered: [...new Set(covered)], tiny: [...tiny] }
}

export type AdPlacementOptions = {
  /** The ad slots. Default: the kit's (`[data-slot="ad-slot"]`). */
  ad?: string
  /** What counts as a block of real content. Default: articles, cards, rails, list items, paragraphs, pictures, video and tables inside `main`. */
  content?: string
  /** How many content blocks must come before the first ad. Default 1; use 3 on a search results page. */
  before?: number
}

/**
 * An ad never comes first: at least `before` blocks of real content sit above the first ad slot.
 * Returns the problems found (none when the page has no ad).
 */
export function adsAfterContent(options: AdPlacementOptions = {}): string[] {
  const adSelector = options.ad ?? '[data-slot="ad-slot"]'
  const contentSelector =
    options.content ??
    'main :is(article, [data-slot="card"], [data-slot="rail"], li, p, img, video, table):not(nav *, [aria-label="breadcrumb"] *)'
  const before = options.before ?? 1

  const ad = document.querySelector(adSelector)
  if (!ad) return []
  let seen = 0
  for (const block of document.querySelectorAll(contentSelector)) {
    if (block.closest(adSelector)) continue
    // Document order: stop at the first block that comes after the ad.
    if (ad.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING) break
    const box = block.getBoundingClientRect()
    if (box.width > 1 && box.height > 1) seen += 1
    if (seen >= before) return []
  }
  return [`the first ad slot comes after ${seen} block(s) of content; ${before} needed`]
}
