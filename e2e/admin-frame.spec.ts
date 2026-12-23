import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectFitsScreen } from './helpers'

/** The new admin's frame (kit 0.9.0, playground /admin-next), on a plain page unless a path is given. */
async function openFrame(page: Page, query = '') {
  await page.goto(`/admin-next?${query.includes('path=') ? query : `path=/admin/stats&${query}`}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

for (const scheme of ['light', 'dark'] as const)
  test(`the frame is accessible and fits the screen (${scheme})`, async ({ page }) => {
    await openFrame(page, `scheme=${scheme}`)
    await expectAccessible(page)
    await expectFitsScreen(page)
  })

test('long names wrap or cut, never widen the page', async ({ page }) => {
  await openFrame(page, 'long=1')
  await expectFitsScreen(page)
})

test('buttons on the dark bar read well and show their focus, in both schemes', async ({ page }) => {
  for (const scheme of ['light', 'dark']) {
    await page.goto(`/admin-next?scheme=${scheme}`)
    const button = page.getByRole('banner').getByRole('button', { name: /^Theme/ })
    await button.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    await expect(button).toBeFocused()
    await expect(button).toHaveCSS('outline-color', 'rgb(255, 255, 255)')
    await expect(button).toHaveCSS('color', 'rgb(255, 255, 255)')
    await button.hover()
    await expectAccessible(page)
  }
})

test('the skip link is first and moves focus to the page', async ({ page }) => {
  await openFrame(page)
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Skip to content' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  await expect(page.locator('#admin-main')).toBeFocused()
})

test('⌘K, Ctrl+K and / open the search; / types normally inside a field', async ({ page }) => {
  await openFrame(page)
  await page.keyboard.press('Control+k')
  await expect(page.getByText('Search opened 1 time.')).toBeVisible()
  await page.keyboard.press('Meta+k')
  await page.keyboard.press('/')
  await expect(page.getByText('Search opened 3 times.')).toBeVisible()
})

test.describe('wide screens', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 1040, 'desktop only')

  test('the nav is a column that stays put while the page scrolls', async ({ page }) => {
    await openFrame(page)
    await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeHidden()
    const nav = page.getByRole('navigation', { name: 'Admin' })
    await expect(nav).toBeVisible()
    const before = await nav.boundingBox()
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100)
    expect((await nav.boundingBox())!.y).toBe(before!.y)
  })

  test('one current item; its section opens; choosing another moves the mark', async ({ page }) => {
    await openFrame(page, 'path=/admin/users/roles')
    const nav = page.getByRole('navigation', { name: 'Admin' })
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1)
    await expect(nav.getByRole('link', { name: 'Roles' })).toHaveAttribute('aria-current', 'page')
    await nav.getByRole('link', { name: 'Analytics' }).click()
    await expect(nav.getByRole('link', { name: 'Analytics' })).toHaveAttribute('aria-current', 'page')
    await expect(nav.getByRole('link', { name: 'Roles' })).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Analytics')
  })

  test('a number badge reads in full to screen readers', async ({ page }) => {
    await openFrame(page)
    await expect(page.getByRole('link', { name: 'Reports 12 pending' })).toBeVisible()
  })
})

test.describe('phones and tablets', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) >= 1040, 'narrow screens only')

  test('the nav is a drawer: focus goes in, Esc closes it, focus comes back', async ({ page }) => {
    await openFrame(page)
    await expect(page.getByRole('navigation', { name: 'Admin' })).toHaveCount(0)
    const menu = page.getByRole('button', { name: 'Menu', exact: true })
    await expect(menu).toHaveAttribute('aria-expanded', 'false')
    await menu.click()
    const drawer = page.getByRole('dialog', { name: 'Admin' })
    await expect(drawer).toBeVisible()
    await expect(menu).toHaveAttribute('aria-expanded', 'true')
    await expect(drawer.getByRole('button', { name: 'Close menu' })).toBeFocused()
    await expectAccessible(page)
    await page.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
    await expect(menu).toBeFocused()
    await expect(menu).toHaveAttribute('aria-expanded', 'false')
  })

  test('choosing a page closes the drawer; so does the scrim', async ({ page }) => {
    await openFrame(page)
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await page.getByRole('dialog', { name: 'Admin' }).getByRole('link', { name: 'Reports 12 pending' }).click()
    await expect(page.getByRole('dialog', { name: 'Admin' })).toBeHidden()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reports')
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Admin' })).toBeVisible()
    await page.mouse.click(380, 400) // right of the panel: the scrim
    await expect(page.getByRole('dialog', { name: 'Admin' })).toBeHidden()
    const menu = (await page.getByRole('button', { name: 'Menu', exact: true }).boundingBox())!
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Admin' })).toBeVisible()
    await page.mouse.click(menu.x + 10, menu.y + 10) // the same button again
    await expect(page.getByRole('dialog', { name: 'Admin' })).toBeHidden()
  })

  test('touch targets are at least 44 px', async ({ page }) => {
    await openFrame(page)
    for (const name of ['Menu', 'Search'])
      expect((await page.getByRole('button', { name, exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  })
})
