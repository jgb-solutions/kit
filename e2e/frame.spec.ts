import { expect, test, type Page } from '@playwright/test'
import { checkTouchTargets } from '../src/testing'
import { expectAccessible, expectFitsScreen } from './helpers'

/**
 * kit/ui's site frame on the showcase's "App frame" page, in its frame view (the invented site
 * alone): the header, the phone's bottom tab bar and the menu drawer. The two layouts swap at
 * 768 px, so each test says which one it is about.
 */
const BASE = 'http://127.0.0.1:4402'
const narrow = (name: string) => ['phone', 'iphone'].includes(name)

async function open(page: Page) {
  await page.goto(`${BASE}/frame/?frame=1`)
  await expect(page.locator('html[data-alive]')).toHaveCount(1)
  await expect(page.locator('[data-slot="site-header"]')).toBeVisible()
}

test('the frame has its landmarks, passes axe and fits the screen', async ({ page }) => {
  await open(page)
  await expect(page.getByRole('banner')).toHaveCount(1)
  await expect(page.getByRole('main')).toHaveCount(1)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Good evening')
  await expectAccessible(page)
  await expectFitsScreen(page)
})

test('the skip link is the first stop and jumps to the content', async ({ page, browserName }, testInfo) => {
  test.skip(narrow(testInfo.project.name) || browserName === 'webkit', 'a keyboard, and a browser that tabs to links')
  await open(page)
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Skip to the content' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  await expect(page.locator('#app-content')).toBeFocused()
})

test('on a phone the sections are a bottom tab bar that stays in view and never covers the end of the page', async ({ page }, testInfo) => {
  test.skip(!narrow(testInfo.project.name), 'the narrow layout')
  await open(page)
  const bar = page.getByRole('navigation', { name: 'Sections' })
  await expect(bar).toHaveAttribute('data-slot', 'tab-bar')
  await expect(page.locator('[data-slot="site-header-nav"]')).toBeHidden()
  const items = bar.getByRole('link')
  await expect(items).toHaveCount(4)
  await expect(bar.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  // Icon over a visible 12 px label, each item at least 44 px each way.
  for (const item of await items.all()) {
    const box = (await item.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    expect(await item.locator('[data-slot="tab-bar-label"]').evaluate((label) => Number.parseFloat(getComputedStyle(label).fontSize))).toBe(
      12,
    )
  }
  // Fixed to the bottom edge, before and after scrolling to the end.
  const viewport = page.viewportSize()!
  const atBottom = async () => {
    const box = (await bar.boundingBox())!
    expect(Math.round(box.y + box.height)).toBe(viewport.height)
  }
  await atBottom()
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await atBottom()
  // The last card of the page sits above the bar, not under it.
  const lastRow = page.locator('[data-slot="rail"]').last()
  const [rowBox, barBox] = await Promise.all([lastRow.boundingBox(), bar.boundingBox()])
  expect(rowBox!.y + rowBox!.height).toBeLessThanOrEqual(barBox!.y)
})

test('on a wide screen the sections are in the header and there is no tab bar', async ({ page }, testInfo) => {
  test.skip(narrow(testInfo.project.name), 'the wide layout')
  await open(page)
  const nav = page.getByRole('navigation', { name: 'Sections' })
  await expect(nav).toHaveCount(1)
  await expect(nav).toHaveAttribute('data-slot', 'site-header-nav')
  await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('[data-slot="tab-bar"]')).toBeHidden()
  expect(await page.locator('[data-slot="tab-bar-spacer"]').evaluate((el) => el.getBoundingClientRect().height)).toBe(0)
})

test('the header stays in view while the page scrolls', async ({ page }) => {
  await open(page)
  await page.evaluate(() => window.scrollTo({ top: 600, behavior: 'instant' }))
  const box = (await page.locator('[data-slot="site-header"]').boundingBox())!
  expect(Math.round(box.y)).toBe(0)
})

test('the menu button opens a drawer with the rest; closing it gives the focus back', async ({ page }) => {
  await open(page)
  const button = page.getByRole('button', { name: 'Menu' })
  await button.click()
  const menu = page.getByRole('dialog', { name: 'Menu' })
  await expect(menu).toBeVisible()
  await expect(menu.getByRole('navigation', { name: 'More' }).getByRole('link')).toHaveCount(5)
  // Nothing is in both places: the tab bar's sections are not repeated in the drawer.
  await expect(menu.getByRole('link', { name: 'Home', exact: true })).toHaveCount(0)
  await expectAccessible(page)
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(button).toBeFocused()
})

test('on a phone every control of the frame has a 44 px touch area and no text is under 12 px', async ({ page }, testInfo) => {
  test.skip(!narrow(testInfo.project.name), 'touch screens')
  await open(page)
  const report = await page.evaluate(checkTouchTargets, { within: 'header, main, nav' })
  expect(report.small, 'controls under 44 px').toEqual([])
  expect(report.covered, "buttons under a neighbour's touch area").toEqual([])
  expect(report.tiny, 'text under 12 px').toEqual([])
})
