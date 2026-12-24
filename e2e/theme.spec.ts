import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectFitsScreen } from './helpers'

/** The light, dark and device switch for Svelte and for React: the same page (playground/theme), the same tests. */
for (const { framework, path } of [
  { framework: 'Svelte', path: '/theme' },
  { framework: 'React', path: '/theme-react' },
])
  test.describe(framework, () => {
    const errors: string[] = []
    test.beforeEach(({ page }) => {
      errors.length = 0
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
    })
    test.afterEach(() => expect(errors).toEqual([]))

    const ready = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-ready')
    const option = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
    const isDark = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme === 'dark')
    /** What the page paints behind the raised button, by its name. */
    const raised = (page: Page) =>
      page.evaluate(() =>
        [...document.querySelectorAll('[data-slot="theme-option"]')]
          .filter((button) => getComputedStyle(button).backgroundColor !== 'rgba(0, 0, 0, 0)')
          .map((button) => button.getAttribute('data-option')),
      )

    test('follows the device, until someone chooses', async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark' })
      await page.goto(path)
      await ready(page)
      expect(await isDark(page)).toBe(true)
      await expect(option(page, 'Same as this device')).toHaveAttribute('aria-pressed', 'true')
      await option(page, 'Light').click()
      expect(await isDark(page)).toBe(false)
      await expect(option(page, 'Light')).toHaveAttribute('aria-pressed', 'true')
      await expect(option(page, 'Same as this device')).toHaveAttribute('aria-pressed', 'false')
      // The device changes: the choice stays, then "device" follows it again.
      await page.emulateMedia({ colorScheme: 'light' })
      await option(page, 'Dark').click()
      expect(await isDark(page)).toBe(true)
      await option(page, 'Same as this device').click()
      expect(await isDark(page)).toBe(false)
      expect(await page.evaluate(() => localStorage.length)).toBe(0)
    })

    test('a page from a cache has the choice before any script of the site runs', async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'light' })
      await page.goto(path)
      await ready(page)
      await option(page, 'Dark').click()
      let blocked = 0
      await page.route('**/*.js', (route) => {
        blocked++
        return route.fulfill({ contentType: 'text/javascript', body: '' })
      })
      await page.reload()
      expect(blocked).toBe(1)
      expect(await isDark(page)).toBe(true)
      expect(await raised(page)).toEqual(['dark'])
      // And the buttons say so once they are live.
      await page.unroute('**/*.js')
      await page.reload()
      await ready(page)
      await expect(option(page, 'Dark')).toHaveAttribute('aria-pressed', 'true')
    })

    test('the other tab changes too, and the colour of the browser’s bar', async ({ page, context }) => {
      await page.emulateMedia({ colorScheme: 'light' })
      await page.goto(path)
      await ready(page)
      const other = await context.newPage()
      await other.goto(path)
      await ready(other)
      await option(other, 'Dark').click()
      await expect(option(page, 'Dark')).toHaveAttribute('aria-pressed', 'true')
      expect(await isDark(page)).toBe(true)
      const bar = () =>
        page.evaluate(() =>
          [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')]
            .filter((meta) => matchMedia(meta.media).matches)
            .map((meta) => meta.content),
        )
      expect(await bar()).toEqual(['#000000'])
      await option(page, 'Same as this device').click()
      expect(await bar()).toEqual(['#ffffff'])
    })

    test('back to a page the browser kept whole: it has the choice made since', async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'light' })
      await page.goto(path)
      await ready(page)
      // As the browser does: the page is as it was, and only this event says it is back.
      await page.evaluate(() => {
        localStorage.setItem('playground:theme', 'dark')
        dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
      })
      expect(await isDark(page)).toBe(true)
      await expect(option(page, 'Dark')).toHaveAttribute('aria-pressed', 'true')
    })

    test('high contrast mode shows which one is chosen', async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active' })
      await page.goto(path)
      await ready(page)
      await option(page, 'Dark').click()
      const looks = await page.evaluate(() =>
        [...document.querySelectorAll('[data-slot="theme-option"]')].map((button) => getComputedStyle(button).backgroundColor),
      )
      expect(looks[1]).not.toBe(looks[0])
      expect(looks[0]).toBe(looks[2])
    })

    test('storage that is blocked: the choice lasts as long as the page', async ({ page }) => {
      await page.addInitScript(() =>
        Object.defineProperty(window, 'localStorage', {
          get: () => {
            throw new DOMException('blocked', 'SecurityError')
          },
        }),
      )
      await page.goto(path)
      await ready(page)
      await option(page, 'Dark').click()
      expect(await isDark(page)).toBe(true)
      await expect(option(page, 'Dark')).toHaveAttribute('aria-pressed', 'true')
    })

    for (const [lang, group, device] of [
      ['en', 'Colours', 'Same as this device'],
      ['fr', 'Couleurs', 'Comme cet appareil'],
      ['es', 'Colores', 'Igual que este dispositivo'],
    ] as const)
      test(`accessible in light and dark, by keyboard, ${lang}`, async ({ page }) => {
        await page.goto(`${path}?lang=${lang}`)
        await ready(page)
        const buttons = page.getByRole('group', { name: group }).getByRole('button')
        await expect(buttons).toHaveCount(3)
        await expect(option(page, device)).toBeVisible()
        for (const at of [0, 1]) {
          await buttons.nth(at).focus()
          await page.keyboard.press('Space')
          await expect(buttons.nth(at)).toHaveAttribute('aria-pressed', 'true')
          await expectAccessible(page)
        }
        await expectFitsScreen(page)
      })
  })

test('without JavaScript there is no switch', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: baseURL! })
  const page = await context.newPage()
  await page.goto('/theme')
  await expect(page.locator('h1')).toBeVisible()
  await expect(page.locator('[data-slot="theme-switch"]')).toBeHidden()
  await context.close()
})
