import { test } from '@playwright/test'
import { PAGES } from '../showcase/site'

/**
 * Review screenshots of the public showcase: every page, in a light and a dark theme, desktop 1280
 * and phone 390, and the phone's menu open. Into SCREENSHOTS_DIR (default .screenshots/showcase). `bun run screenshots:showcase`.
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
        await page.locator('html[data-alive]').waitFor({ state: 'attached' })
        await page.waitForTimeout(250)
        await page.screenshot({ path: `${DIR}/showcase-${info.id}-${look}-${label}.png`, fullPage: true })
      }
      // The app frame alone (its frame view), as a visitor of such a site would see it.
      await page.goto(`${BASE}/frame/?frame=1&${query}`)
      await page.locator('html[data-alive]').waitFor({ state: 'attached' })
      await page.waitForTimeout(250)
      await page.screenshot({ path: `${DIR}/showcase-app-frame-${look}-${label}.png` })
      if (mobile) {
        // Its menu drawer: everything that isn't in the tab bar.
        await page.getByRole('button', { name: 'Menu' }).click()
        await page.getByRole('dialog', { name: 'Menu' }).waitFor()
        await page.waitForTimeout(600)
        await page.screenshot({ path: `${DIR}/showcase-app-frame-menu-${look}-${label}.png` })
      }
      if (mobile) {
        // The phone's menu: the pages and the controls, in a drawer.
        await page.goto(`${BASE}/?${query}`)
        await page.locator('html[data-alive]').waitFor({ state: 'attached' })
        await page.getByRole('button', { name: 'Menu' }).click()
        await page.getByRole('dialog', { name: 'Menu' }).waitFor()
        await page.waitForTimeout(600)
        await page.screenshot({ path: `${DIR}/showcase-menu-${look}-${label}.png` })
      }
    }
    await context.close()
  })
}
