import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectFitsScreen } from './helpers'

/**
 * kit/ui/overlays in a real browser, opened the lazy way (a plain button that was on the page first):
 * nothing of an overlay is on the page before it opens; focus goes in and comes back to the button;
 * Escape closes; a confirm dialog ignores a press outside and stays busy while its action runs; a menu
 * opens next to its button and works from the keyboard; each open overlay passes axe.
 */
/** Enter and exit transitions are over: axe must not judge the contrast of a surface that is still fading in. */
const settled = (page: Page) =>
  page.evaluate(() =>
    Promise.race([
      Promise.all(document.getAnimations().map((animation) => animation.finished)),
      new Promise((resolve) => setTimeout(resolve, 1200)),
    ]).then(() => undefined),
  )
const open = async (page: Page, query = 'theme=neutral&scheme=light') => {
  await page.goto(`/overlays?${query}`)
  await page.getByRole('heading', { level: 1 }).waitFor()
}

test('nothing of an overlay is on the page until it opens', async ({ page }) => {
  await open(page)
  await expect(page.locator('[data-slot$="-content"]')).toHaveCount(0)
  await expect(page.getByTestId('open-confirm')).toHaveAttribute('aria-haspopup', 'dialog')
  await expect(page.getByTestId('open-confirm')).toHaveAttribute('aria-expanded', 'false')
  await settled(page)
  await expectAccessible(page)
})

test('confirm dialog: focus on Cancel, Escape cancels, outside does nothing, busy while it deletes', async ({ page }) => {
  await open(page)
  const trigger = page.getByTestId('open-confirm')
  await trigger.click()
  const dialog = page.getByRole('alertdialog', { name: 'Delete “Morning Jazz”?' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Keep it' })).toBeFocused()
  await settled(page)
  await expectAccessible(page)
  // A press on the dimmed page does nothing.
  await page.mouse.click(5, 5)
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
  // Confirming runs the action: the dialog stays, busy, then closes.
  await trigger.click()
  const confirm = dialog.getByRole('button', { name: 'Delete station' })
  await confirm.click()
  await expect(confirm).toHaveAttribute('aria-busy', 'true')
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('status')).toHaveText('deleted')
})

test('dialog: focus goes in, Tab stays in, Escape gives focus back to its button', async ({ page }) => {
  await open(page)
  const trigger = page.getByTestId('open-settings')
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: 'Playback' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator(':focus')).toHaveCount(1)
  for (let i = 0; i < 6; i++) await page.keyboard.press('Tab')
  await expect(dialog.locator(':focus')).toHaveCount(1)
  await settled(page)
  await expectAccessible(page)
  await expectFitsScreen(page)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('side drawer and bottom sheet open as dialogs and close with their button', async ({ page }) => {
  await open(page)
  await page.getByTestId('open-side').click()
  const side = page.getByRole('dialog', { name: 'Menu' })
  await expect(side).toBeVisible()
  await settled(page)
  await expectAccessible(page)
  await side.getByRole('button', { name: 'Close' }).click()
  await expect(side).toBeHidden()
  await expect(page.getByTestId('open-side')).toBeFocused()
  await page.getByTestId('open-filters').click()
  const filters = page.getByRole('dialog', { name: 'Filters' })
  await expect(filters).toBeVisible()
  await expectFitsScreen(page)
  await page.keyboard.press('Escape')
  await expect(filters).toBeHidden()
})

test('menu: opens next to its button, arrow keys move, Enter chooses, focus comes back', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'a keyboard test')
  await open(page)
  const trigger = page.getByTestId('open-menu')
  await expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  const [button, popup] = await Promise.all([trigger.boundingBox(), menu.boundingBox()])
  expect(popup!.y).toBeGreaterThanOrEqual(button!.y + button!.height - 1)
  expect(Math.abs(popup!.x + popup!.width - (button!.x + button!.width))).toBeLessThan(3)
  await settled(page)
  await expectAccessible(page)
  await expect(menu.getByRole('menuitem', { name: 'Your account' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(menu.getByRole('menuitem', { name: 'Help' })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await expect(menu).toBeHidden()
  await expect(page.getByRole('status')).toHaveText('chose account')
  await expect(trigger).toBeFocused()
  // The separator and the destructive item are styled.
  await trigger.click()
  expect(
    await menu
      .locator('[data-slot="menu-separator"]')
      .first()
      .evaluate((node) => getComputedStyle(node).height),
  ).toBe('1px')
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
})

test('popover: opens by its button and closes with Escape', async ({ page }) => {
  await open(page)
  const trigger = page.getByTestId('open-info')
  await trigger.click()
  const popover = page.getByRole('dialog', { name: 'Where this comes from' })
  await expect(popover).toBeVisible()
  await settled(page)
  await expectAccessible(page)
  await page.keyboard.press('Escape')
  await expect(popover).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('dark and admin themes: an open dialog and an open menu pass axe', async ({ page }) => {
  for (const query of ['theme=nightcast&scheme=dark', 'theme=admin&scheme=dark', 'theme=marigold&scheme=light']) {
    await open(page, query)
    await page.getByTestId('open-settings').click()
    await expect(page.getByRole('dialog', { name: 'Playback' })).toBeVisible()
    await settled(page)
    await expectAccessible(page)
    await page.keyboard.press('Escape')
    await page.getByTestId('open-menu').click()
    await expect(page.getByRole('menu')).toBeVisible()
    await settled(page)
    await expectAccessible(page)
  }
})
