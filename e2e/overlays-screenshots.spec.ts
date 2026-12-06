import { test } from '@playwright/test'

/**
 * Review screenshots of kit/ui/overlays for the owner: each overlay open, in three themes, desktop 1280
 * and phone 390. Into SCREENSHOTS_DIR (default .screenshots/overlays). `bun run screenshots:overlays`.
 */
const DIR = process.env.SCREENSHOTS_DIR ?? '.screenshots/overlays'
const SIZES = [
  ['desktop', { width: 1280, height: 800 }, false],
  ['phone', { width: 390, height: 844 }, true],
] as const
const THEMES = ['neutral-light', 'nightcast-dark', 'admin-light', 'admin-dark', 'marigold-light'] as const
const OVERLAYS = ['confirm', 'settings', 'side', 'filters', 'menu', 'info'] as const

for (const [label, viewport, mobile] of SIZES) {
  test(`@screenshots overlays ${label}`, async ({ browser }) => {
    test.setTimeout(240_000)
    const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2 })
    const page = await context.newPage()
    for (const look of THEMES) {
      const [theme, scheme] = look.split('-')
      for (const overlay of OVERLAYS) {
        await page.goto(`/overlays?theme=${theme}&scheme=${scheme}`)
        await page.getByTestId(`open-${overlay}`).click()
        await page.locator('dialog[open], [data-slot$="-content"]').first().waitFor()
        // Fades are CSS transitions; a drawer slides in on a spring, which takes a little longer.
        await page.evaluate(() =>
          Promise.race([
            Promise.all(document.getAnimations().map((animation) => animation.finished)),
            new Promise((resolve) => setTimeout(resolve, 1200)),
          ]).then(() => undefined),
        )
        await page.waitForTimeout(overlay === 'side' || overlay === 'filters' ? 900 : 250)
        await page.screenshot({ path: `${DIR}/overlay-${overlay}-${look}-${label}.png` })
      }
    }
    await context.close()
  })
}
