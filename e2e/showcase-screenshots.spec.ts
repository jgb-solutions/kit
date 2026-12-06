import { test } from '@playwright/test'
import { PAGES } from '../showcase/site'

/**
 * Review screenshots of the public showcase: every page, in a light and a dark theme, desktop 1280
 * and phone 390. Into SCREENSHOTS_DIR (default .screenshots/showcase). `bun run screenshots:showcase`.
 */
const BASE = 'http://127.0.0.1:4402'
const DIR = process.env.SCREENSHOTS_DIR ?? '.screenshots/showcase'
const SIZES = [
  ['desktop', { width: 1280, height: 800 }, false],
  ['phone', { width: 390, height: 844 }, true],
] as const
const LOOKS = [
  ['neutral-light', 'theme=neutral&scheme=light'],
  ['nightcast-dark', 'theme=nightcast'],
] as const

for (const [label, viewport, mobile] of SIZES) {
  test(`@screenshots showcase ${label}`, async ({ browser }) => {
    test.setTimeout(180_000)
    const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2 })
    const page = await context.newPage()
    for (const [look, query] of LOOKS) {
      for (const info of PAGES) {
        await page.goto(`${BASE}${info.path}?${query}`)
        await page.locator('select[name="theme"]').waitFor()
        await page.waitForTimeout(250)
        await page.screenshot({ path: `${DIR}/showcase-${info.id}-${look}-${label}.png`, fullPage: true })
      }
    }
    await context.close()
  })
}
