import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectFitsScreen } from './helpers'

/**
 * kit/ui's Dialog on the browser's own <dialog>, in Chromium, Firefox and WebKit: it opens with no
 * loading step, focus starts where the dialog says and comes back to the button, a press outside
 * and Escape close it, the page behind can't be used, and a menu inside closes before the dialog does.
 */
const settled = async (page: Page) => {
  // A menu's first frame is invisible, and its fade isn't an animation yet: measured there, its colours would be too pale.
  await expect(page.locator('[data-starting-style]')).toHaveCount(0)
  await page.evaluate(() =>
    Promise.race([
      // allSettled: a transition that is cancelled (a hover that ends) rejects its promise.
      Promise.allSettled(document.getAnimations().map((animation) => animation.finished)),
      new Promise((resolve) => setTimeout(resolve, 1200)),
    ]).then(() => undefined),
  )
}
const open = async (page: Page, query = 'theme=neutral&scheme=light') => {
  await page.goto(`/overlays?${query}`)
  await page.getByRole('heading', { level: 1 }).waitFor()
}

test('a dialog is on the page from the start, closed, and opens as a modal the browser knows', async ({ page }) => {
  await open(page)
  const element = page.locator('dialog[data-slot="dialog"]').first()
  await expect(element).toBeHidden()
  await page.getByTestId('open-rename').click()
  const dialog = page.getByRole('dialog', { name: 'Rename the list' })
  await expect(dialog).toBeVisible()
  // A real modal: in the top layer, with the rest of the page inert. No ARIA stands in for it.
  expect(await dialog.evaluate((node) => node.matches(':modal'))).toBe(true)
  expect(await dialog.getAttribute('role')).toBeNull()
  expect(await dialog.getAttribute('aria-modal')).toBeNull()
  await settled(page)
  await expectAccessible(page)
  await expectFitsScreen(page)
})

test('focus starts on the field the dialog names, and comes back to the button', async ({ page }) => {
  await open(page)
  const trigger = page.getByTestId('open-rename')
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: 'Rename the list' })
  await expect(dialog.getByLabel('Name')).toBeFocused()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('a press outside closes it; a press inside, or a drag that ends outside, does not', async ({ page }) => {
  await open(page)
  await page.getByTestId('open-rename').click()
  const dialog = page.getByRole('dialog', { name: 'Rename the list' })
  await expect(dialog).toBeVisible()
  await settled(page)
  const box = (await dialog.boundingBox())!
  // Inside, on its padding.
  await page.mouse.click(box.x + 4, box.y + 4)
  await expect(dialog).toBeVisible()
  // Pressed inside, released on the dimmed page: a text selection that ran over the edge.
  const outside = box.y > 40 ? { x: box.x + box.width / 2, y: box.y - 20 } : { x: box.x + box.width / 2, y: 4 }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(outside.x, outside.y)
  await page.mouse.up()
  await expect(dialog).toBeVisible()
  // Pressed and released on the dimmed page.
  await page.mouse.click(outside.x, outside.y)
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('open-rename')).toBeFocused()
})

test('the page behind an open dialog cannot be used, by pointer or by keyboard', async ({ page }) => {
  await open(page)
  await page.getByTestId('open-rename').click()
  const dialog = page.getByRole('dialog', { name: 'Rename the list' })
  await expect(dialog).toBeVisible()
  expect(await page.getByTestId('open-settings').evaluate((node) => node.matches(':focus-within') || node.closest('dialog') !== null)).toBe(
    false,
  )
  // Tab many times: focus is in the dialog or on the browser's own controls, never on the page behind.
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab')
    expect(
      await page.evaluate(() => document.activeElement === document.body || document.activeElement!.closest('dialog[open]') !== null),
    ).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('Escape closes with the exit, and the dialog can open again', async ({ page }) => {
  await open(page)
  const trigger = page.getByTestId('open-rename')
  for (let round = 0; round < 2; round++) {
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: 'Rename the list' })
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(page.locator('dialog[data-closing]')).toHaveCount(0)
    await expect(trigger).toBeFocused()
  }
})

test('a menu inside a dialog: Escape closes the menu first, then the dialog', async ({ page }) => {
  await open(page)
  await page.getByTestId('open-share').click()
  const dialog = page.getByRole('dialog', { name: 'Share this list' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Who can open it' }).click()
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  await settled(page)
  await expectAccessible(page)
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(dialog).toBeVisible()
  // The menu works inside the modal: it is not behind it, and not inert.
  await dialog.getByRole('button', { name: 'Who can open it' }).click()
  await menu.getByRole('menuitem', { name: 'Only people I add' }).click()
  await expect(page.getByRole('status')).toHaveText('chose people')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('a drawer is a modal too, on the edge it was given', async ({ page }) => {
  await open(page)
  await page.getByTestId('open-side').click()
  const side = page.getByRole('dialog', { name: 'Menu' })
  await expect(side).toBeVisible()
  await settled(page)
  expect(await side.evaluate((node) => node.matches(':modal'))).toBe(true)
  const viewport = page.viewportSize()!
  const box = (await side.boundingBox())!
  expect(Math.round(box.x + box.width)).toBe(viewport.width)
  expect(Math.round(box.height)).toBe(viewport.height)
  // A press on the dimmed page closes a drawer.
  await page.mouse.click(4, viewport.height / 2)
  await expect(side).toBeHidden()
})
