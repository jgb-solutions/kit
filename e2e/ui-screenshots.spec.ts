import { test } from '@playwright/test'

/**
 * Review screenshots of kit/ui for the owner: every theme in each scheme it has, desktop 1280 and
 * phone 390, plus all five themes side by side. Into SCREENSHOTS_DIR (default .screenshots/ui).
 * `bun run screenshots:ui`. Not part of the test run.
 */
const DIR = process.env.SCREENSHOTS_DIR ?? '.screenshots/ui'
const SIZES = [
  ['desktop', { width: 1280, height: 900 }, false],
  ['phone', { width: 390, height: 844 }, true],
] as const
const THEMES = [
  'neutral-light',
  'neutral-dark',
  'admin-light',
  'admin-dark',
  'nightcast-dark',
  'tidepool-light',
  'marigold-light',
  'marigold-dark',
] as const

for (const [label, viewport, mobile] of SIZES) {
  test(`@screenshots ui ${label}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2 })
    const page = await context.newPage()
    for (const look of THEMES) {
      const [theme, scheme] = look.split('-')
      await page.goto(`/ui?theme=${theme}&scheme=${scheme}`)
      await page.getByRole('heading', { level: 1 }).waitFor()
      await page.screenshot({ path: `${DIR}/ui-${look}-${label}.png`, fullPage: true })
    }
    for (const scheme of ['light', 'dark']) {
      await page.goto(`/ui?view=themes&scheme=${scheme}`)
      await page.locator('[data-kit-theme]').first().waitFor()
      await page.screenshot({ path: `${DIR}/ui-all-themes-${scheme}-${label}.png`, fullPage: true })
    }
    await page.goto('/ui?theme=tidepool&long=1')
    await page.getByRole('heading', { level: 1 }).waitFor()
    await page.screenshot({ path: `${DIR}/ui-tidepool-long-text-${label}.png`, fullPage: true })
    await context.close()
  })
}
