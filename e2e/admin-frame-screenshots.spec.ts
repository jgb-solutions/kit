import { test } from '@playwright/test'

/**
 * Review screenshots of the new admin's frame for the owner: light and dark, desktop (1280) and
 * phone (390), with the drawer open on the phone. Saved to SCREENSHOTS_DIR (default
 * .screenshots/admin). `bun --bun playwright test e2e/admin-frame-screenshots.spec.ts`.
 */
const DIR = process.env.SCREENSHOTS_DIR ?? '.screenshots/admin'
const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } }

for (const scheme of ['light', 'dark'] as const)
  for (const [label, viewport] of Object.entries(sizes))
    test(`@screenshots admin frame ${label} ${scheme}`, async ({ browser }) => {
      const context = await browser.newContext({ viewport, hasTouch: label === 'phone', isMobile: label === 'phone' })
      const page = await context.newPage()
      await page.goto(`/admin-next?scheme=${scheme}&path=/admin/users/roles`)
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: `${DIR}/frame-${label}-${scheme}.png` })
      if (label === 'phone') {
        await page.getByRole('button', { name: 'Menu' }).click()
        await page.getByRole('dialog').waitFor()
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${DIR}/frame-${label}-${scheme}-drawer.png` })
      }
      await context.close()
    })
