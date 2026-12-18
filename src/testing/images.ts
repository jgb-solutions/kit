/**
 * kit/testing/images: the oversized-image check for an app's Playwright tests (import it in e2e only).
 * On a page at 1280 and 390 px, no loaded <img> may have a file wider than 2.5x the width it's shown
 * at (room for a sharp 2x copy, never a full-size original). SVGs and images that haven't loaded are
 * left out; the page is scrolled through first so lazy images load.
 *
 *   import { expectNoOversizedImages } from '@jgb-solutions/kit/testing/images'
 *   test('home has no oversized images', async ({ page }) => {
 *     await page.goto('/')
 *     await expectNoOversizedImages(page)
 *   })
 */
import type { Page } from '@playwright/test'

export type OversizedImage = {
  src: string
  /** The file's width in px. */
  natural: number
  /** The width it's shown at, in CSS px. */
  shown: number
  /** natural / shown, to one decimal. */
  ratio: number
}

export type OversizedOptions = {
  /** Largest natural width / shown width. Default 2.5. */
  maxRatio?: number
  /** Skip images whose src matches (a small static file, a badge). */
  ignore?: RegExp
}

export type OversizedReport = { width: number; images: OversizedImage[] }

/** The widths every page is checked at: desktop and phone. */
export const OVERSIZED_WIDTHS = [1280, 390] as const

/** Oversized images on the page as it is now (the viewport is the caller's): scrolls it through, then measures. */
export async function findOversizedImages(page: Page, options: OversizedOptions = {}): Promise<OversizedImage[]> {
  const maxRatio = options.maxRatio ?? 2.5
  const ignore = options.ignore?.source
  const flags = options.ignore?.flags
  // Down the page, so lazy images load; then back to the top.
  await page.evaluate(async () => {
    const step = Math.max(200, window.innerHeight - 100)
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      window.scrollTo(0, y)
      await new Promise((done) => setTimeout(done, 100))
    }
    window.scrollTo(0, 0)
  })
  await page.waitForLoadState('networkidle').catch(() => undefined)
  return page.evaluate(
    ({ maxRatio, ignore, flags }) => {
      const skip = ignore ? new RegExp(ignore, flags) : undefined
      const found: { src: string; natural: number; shown: number; ratio: number }[] = []
      for (const image of document.querySelectorAll('img')) {
        const src = image.currentSrc || image.src
        const shown = image.getBoundingClientRect().width
        if (!image.complete || image.naturalWidth === 0 || shown < 1) continue
        if (!src || /^data:image\/svg|\.svg(\?|#|$)/i.test(src) || skip?.test(src)) continue
        if (image.naturalWidth > maxRatio * shown) {
          found.push({
            src,
            natural: image.naturalWidth,
            shown: Math.round(shown),
            ratio: Math.round((image.naturalWidth / shown) * 10) / 10,
          })
        }
      }
      return found
    },
    { maxRatio, ignore, flags },
  )
}

/**
 * Fails (throws, with each offending src and its sizes) when an image on the page is too large for its
 * box, at 1280 and at 390 px wide. Leaves the viewport at the last width; use a fresh page per test.
 */
export async function expectNoOversizedImages(page: Page, options: OversizedOptions = {}): Promise<void> {
  const reports: OversizedReport[] = []
  const height = (width: number) => (width < 768 ? 844 : 900)
  for (const width of OVERSIZED_WIDTHS) {
    await page.setViewportSize({ width, height: height(width) })
    reports.push({ width, images: await findOversizedImages(page, options) })
  }
  const lines = reports.flatMap(({ width, images }) =>
    images.map((image) => `at ${width} px: ${image.src} is ${image.natural} px wide, shown at ${image.shown} px (${image.ratio}x)`),
  )
  if (lines.length) throw new Error(`Images more than ${options.maxRatio ?? 2.5}x wider than shown:\n${lines.join('\n')}`)
}
