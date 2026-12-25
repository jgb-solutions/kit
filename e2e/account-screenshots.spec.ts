import { test } from '@playwright/test'

/**
 * Review screenshots of kit/account for the owner: both themes (Nightcast dark, Tidepool light), desktop
 * 1280 and phone 390, web pages and the Expo screen (react-native-web). Into SCREENSHOTS_DIR (default
 * .screenshots/account). `bun run screenshots:account`. Not part of the test run.
 */
const DIR = process.env.SCREENSHOTS_DIR ?? '.screenshots/account'
const SIZES = [
  ['desktop', { width: 1280, height: 900 }, false],
  ['phone', { width: 390, height: 844 }, true],
] as const

for (const theme of ['nightcast', 'tidepool'] as const) {
  for (const [label, viewport, mobile] of SIZES) {
    test(`@screenshots account ${label} ${theme}`, async ({ browser }) => {
      const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2 })
      const page = await context.newPage()
      for (const view of [
        'sign-in',
        'sign-up',
        'account',
        'account-google',
        'address',
        'recovery',
        'account-removed',
        'account-passkey',
        'sign-up-no-email',
      ]) {
        await page.goto(`/account?theme=${theme}&view=${view}`)
        await page.evaluate(() => document.fonts.ready)
        await page.screenshot({ path: `${DIR}/web-${view}-${label}-${theme}.png`, fullPage: true })
      }
      for (const lang of ['fr', 'es'])
        for (const view of ['address', 'recovery', 'account-removed', 'account-passkey']) {
          await page.goto(`/account?theme=${theme}&view=${view}&lang=${lang}`)
          await page.evaluate(() => document.fonts.ready)
          await page.screenshot({ path: `${DIR}/web-${view}-${lang}-${label}-${theme}.png`, fullPage: true })
        }
      // A refusal, as the person sees it.
      await page.goto(`/account?theme=${theme}&view=sign-in`)
      await page.getByLabel('Username or email').fill('ada')
      await page.getByLabel('Password', { exact: true }).fill('wrong password')
      await page.getByRole('button', { name: 'Sign in', exact: true }).click()
      await page.getByRole('alert').waitFor()
      await page.screenshot({ path: `${DIR}/web-sign-in-error-${label}-${theme}.png`, fullPage: true })
      if (mobile)
        for (const view of ['sign-in', 'sign-up', 'address', 'profile']) {
          await page.goto(`/account-native?theme=${theme}&view=${view}`)
          await page.evaluate(() => document.fonts.ready)
          await page.waitForTimeout(200)
          const height = await page.evaluate(
            () => (document.querySelector('#root [data-testid], #root > div > div') as HTMLElement | null)?.scrollHeight ?? 844,
          )
          await page.setViewportSize({ width: viewport.width, height: Math.max(844, height + 40) })
          await page.screenshot({ path: `${DIR}/expo-${view}-${label}-${theme}.png` })
          await page.setViewportSize(viewport)
        }
      await context.close()
    })
  }
}
