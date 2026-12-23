import { expect, test } from '@playwright/test'

/** kit/update's note for review, @screenshots: light and dark, desktop and phone, in three languages. Not run by `test:e2e`. */
const SITE = 'http://127.0.0.1:4403'
const WIDTHS = { desktop: { width: 1280, height: 420 }, phone: { width: 390, height: 420 } }

for (const [size, viewport] of Object.entries(WIDTHS))
  for (const colorScheme of ['light', 'dark'] as const)
    for (const [state, lang] of [
      ['ready', 'en'],
      ['ready', 'fr'],
      ['ready', 'es'],
      ['playing', 'en'],
      ['broke', 'en'],
      ['broke', 'fr'],
      ['broke', 'es'],
      // A site's own accent colour.
      ['red', 'en'],
    ] as const)
      test(`${state} ${lang} ${size} ${colorScheme} @screenshots`, async ({ page, context }) => {
        await page.setViewportSize(viewport)
        await page.emulateMedia({ colorScheme })
        await page.goto(`${SITE}/?lang=${lang}`)
        if (state === 'ready') await page.getByLabel('Message').fill('Dear Mara, thank you for the song.')
        else await page.getByRole('button', { name: 'Play' }).click()
        await context.addCookies([{ name: 'build', value: 'b', url: SITE }])
        if (state === 'red')
          await page.addStyleTag({
            content:
              colorScheme === 'light'
                ? ':root:root:root { --primary: #c81e1e; --primary-foreground: #fff; --primary-text: #b91c1c }'
                : ':root:root:root { --primary: #dc2626; --primary-foreground: #fff; --primary-text: #f87171 }',
          })
        if (state === 'broke' || state === 'red') await page.getByRole('link', { name: 'Song one' }).click()
        else
          await page.evaluate(() => {
            for (const hidden of [true, false]) {
              Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
              document.dispatchEvent(new Event('visibilitychange'))
            }
          })
        await expect(page.locator('[data-slot="update-note"]')).toBeVisible()
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home')
        await page.screenshot({ path: `.screenshots/update/${state}-${lang}-${size}-${colorScheme}.png` })
      })
