import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectFitsScreen } from './helpers'

/** The new admin's list page (kit 0.9.0, playground /admin-next, users behind a pretend server). */
async function openList(page: Page, query = '') {
  await page.goto(`/admin-next?path=/admin/users${query ? `&${query}` : ''}`)
  await expect(page.locator('[data-slot="admin-index"] [data-row-id]').filter({ visible: true }).first()).toBeVisible()
  // A mark that a full reload would wipe.
  await page.evaluate(() => Object.assign(window, { stayed: true }))
}
const stayed = (page: Page) => page.evaluate(() => (window as Window & { stayed?: boolean }).stayed === true)
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 640
// One table for every width (it stacks into cards on narrow screens).
const rowsOf = (page: Page) => page.locator('[data-slot="admin-table"] tbody tr[data-row-id]')

for (const scheme of ['light', 'dark'] as const)
  test(`the list is accessible and fits the screen (${scheme})`, async ({ page }) => {
    await openList(page, `scheme=${scheme}`)
    await expectAccessible(page)
    await expectFitsScreen(page)
  })

test('the first load shows skeleton rows, then the rows', async ({ page }) => {
  await page.goto('/admin-next?path=/admin/users')
  await expect(page.locator('[aria-busy="true"]').first()).toBeAttached()
  await expect(rowsOf(page).first()).toBeVisible()
  await expect(page.locator('[data-slot="admin-skeleton-row"]')).toHaveCount(0)
})

test('a filter updates the list at once, keeps the old rows while loading, and says the count', async ({ page }) => {
  await openList(page)
  await page.getByRole('combobox', { name: 'Status' }).selectOption('suspended')
  // The old rows stay (faded) while the new ones load: never a blank table.
  await expect(page.locator('[data-slot="admin-index"][data-refreshing]')).toBeAttached()
  expect(await rowsOf(page).count()).toBeGreaterThan(0)
  await expect(page).toHaveURL(/status=suspended/)
  await expect(page.getByRole('button', { name: 'Remove filter Status: Suspended' })).toBeVisible()
  await expect(page.locator('[data-slot="admin-index"][data-refreshing]')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: /^\d[\d,]* users$/ })).toBeAttached()
  for (const status of await rowsOf(page).locator('[data-slot="badge"]').filter({ hasNotText: 'Admin' }).allTextContents())
    expect(status).toBe('Suspended')
  expect(await stayed(page)).toBe(true)
})

test('the search follows the typing; / jumps to it; Escape clears it', async ({ page }) => {
  await openList(page)
  await page.keyboard.press('/')
  const search = page.getByRole('searchbox', { name: 'Search users' })
  await expect(search).toBeFocused()
  await page.keyboard.type('ada')
  await expect(page).toHaveURL(/q=ada/)
  await expect(rowsOf(page).first()).toContainText(/ada/i)
  await page.keyboard.press('Escape')
  await expect(page).not.toHaveURL(/q=/)
  expect(await stayed(page)).toBe(true)
})

test('letters typed while a slow list loads stay; Back and Clear all still change the field', async ({ page }) => {
  await openList(page, 'slow=600')
  const search = page.getByRole('searchbox', { name: 'Search users' })
  await search.pressSequentially('a')
  // Long enough to be sent, not to be answered.
  await page.waitForTimeout(350)
  await search.pressSequentially('da lov', { delay: 90 })
  await expect(page).toHaveURL(/q=ada(\+|%20)lov/)
  await page.waitForTimeout(700)
  await expect(search).toHaveValue('ada lov')
  await page.goBack()
  await expect(search).toHaveValue('a')
  await page.waitForTimeout(400)
  await expect(search).toHaveValue('a')
  await page.getByRole('button', { name: 'Clear all' }).click()
  await expect(search).toHaveValue('')
  await expect(page).not.toHaveURL(/q=/)
  await page.waitForTimeout(700)
  await expect(search).toHaveValue('')
})

test('chips come off by keyboard; Clear all removes the rest; Back brings them back', async ({ page }) => {
  await openList(page, 'status=suspended,banned&role=user')
  const remove = page.getByRole('button', { name: 'Remove filter Status: Suspended' })
  await remove.focus()
  await page.keyboard.press('Enter')
  await expect(remove).toHaveCount(0)
  await expect(page).toHaveURL(/status=banned/)
  // Focus stays in the chips.
  await expect(page.getByRole('button', { name: 'Remove filter Status: Banned' })).toBeFocused()
  await page.getByRole('button', { name: 'Clear all' }).click()
  await expect(page.getByRole('list', { name: 'Filters' })).toHaveCount(0)
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Remove filter Status: Banned' })).toBeVisible()
})

test('views are tabs that keep the sort and drop the filters', async ({ page }) => {
  await openList(page, 'sort=name&status=active')
  await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Admins' }).click()
  await expect(page).toHaveURL(/view=admins&sort=name$/)
  await expect(page.getByRole('link', { name: 'Admins' })).toHaveAttribute('aria-current', 'page')
  expect(await stayed(page)).toBe(true)
})

test('pages change in place, with the cursor in the URL; Back returns', async ({ page }) => {
  await openList(page)
  const first = await rowsOf(page).first().getAttribute('data-row-id')
  await expect(page.getByRole('link', { name: 'Previous page' })).toHaveAttribute('aria-disabled', 'true')
  await page.getByRole('link', { name: 'Next page' }).click()
  await expect(page).toHaveURL(/after=u\d+/)
  await expect(rowsOf(page).first()).not.toHaveAttribute('data-row-id', first!)
  await expect(page.getByRole('link', { name: 'Previous page' })).toHaveAttribute('href', /before=u\d+/)
  await page.goBack()
  await expect(rowsOf(page).first()).toHaveAttribute('data-row-id', first!)
  expect(await stayed(page)).toBe(true)
})

test('bulk actions are instant, with Undo in a toast that stays', async ({ page }) => {
  await openList(page, 'status=active')
  if (!wide(page)) await page.getByRole('button', { name: 'Select', exact: true }).click()
  const rows = rowsOf(page)
  const names = [await rows.nth(0).getAttribute('data-row-id'), await rows.nth(1).getAttribute('data-row-id')]
  for (const id of names) await page.locator(`[data-row-id="${id}"] [type="checkbox"]`).filter({ visible: true }).click()
  const bar = page.locator('[data-slot="admin-bulk-bar"]')
  await expect(bar).toContainText('2 selected')
  await expect(bar).toBeInViewport()
  await expect(page.getByRole('status').filter({ hasText: '2 selected' })).toBeAttached()
  await bar.getByRole('button', { name: 'Suspend' }).click()
  // Optimistic: the rows change before any answer.
  await expect(page.locator(`[data-row-id="${names[0]}"]`).filter({ visible: true })).toContainText('Suspended')
  const toast = page.locator('[data-slot="admin-toast"]')
  await expect(toast).toContainText('2 users suspended')
  // It stands out from the page in both schemes: its edge is 3:1 against it, its text 4.5:1 on it.
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const [edge, text] = await toast.evaluate((element) => {
      const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      const light = (colour: string) => {
        pixel.fillStyle = colour
        pixel.fillRect(0, 0, 1, 1)
        const [r = 0, g = 0, b = 0] = [...pixel.getImageData(0, 0, 1, 1).data].map((value) =>
          value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4,
        )
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const contrast = (a: string, b: string) => {
        const [low = 0, high = 0] = [light(a), light(b)].sort((x, y) => x - y)
        return (high + 0.05) / (low + 0.05)
      }
      const own = getComputedStyle(element)
      const behind = getComputedStyle(document.querySelector('[data-slot="admin-frame"]')!)
      return [contrast(own.borderTopColor, behind.backgroundColor), contrast(own.color, own.backgroundColor)]
    })
    expect(edge).toBeGreaterThanOrEqual(3)
    expect(text).toBeGreaterThanOrEqual(4.5)
  }
  await expect(bar).toHaveCount(0)
  await page.waitForTimeout(5500)
  await expect(toast).toBeVisible()
  await toast.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator(`[data-row-id="${names[0]}"]`).filter({ visible: true })).toContainText('Active')
  await expect(toast).toHaveCount(0)
})

test.describe('wide screens', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 640, 'table only')

  test('the header row sticks under the top bar while the page scrolls', async ({ page }) => {
    await openList(page)
    await page.evaluate(() => scrollTo(0, 1200))
    const header = page.getByRole('columnheader', { name: 'Email' })
    await expect.poll(async () => Math.round((await header.boundingBox())!.y)).toBe(56)
  })

  test('too wide for its room: a focusable, named region that scrolls, the name column staying put', async ({ page }) => {
    await page.setViewportSize({ width: 760, height: 800 })
    await openList(page)
    const region = page.getByRole('region', { name: 'Users' })
    await expect(region).toHaveAttribute('tabindex', '0')
    const name = rowsOf(page).first().getByRole('rowheader')
    const before = (await name.boundingBox())!.x
    await region.focus()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => region.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
    expect(Math.round((await name.boundingBox())!.x)).toBe(Math.round(before))
    await expectAccessible(page)
  })

  test('only the sorted column shows an arrow', async ({ page }) => {
    await openList(page)
    const icons = page.locator('[data-slot="admin-sort-icon"]').filter({ visible: true })
    await expect(icons).toHaveCount(1)
    await expect(
      page.getByRole('columnheader', { name: 'Joined' }).locator('[data-slot="admin-sort-icon"]').filter({ visible: true }),
    ).toHaveAttribute('data-direction', 'descending')
  })

  test('a real table: caption, headers, the sorted column says its order', async ({ page }) => {
    await openList(page)
    const table = page.getByRole('table', { name: 'Users' })
    await expect(table).toBeVisible()
    await expect(table.getByRole('columnheader', { name: 'Joined' })).toHaveAttribute('aria-sort', 'descending')
    await table.getByRole('button', { name: 'Name' }).click()
    await expect(page).toHaveURL(/sort=name/)
    await expect(table.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'ascending')
  })

  test('the whole row opens the record, and Back keeps the list', async ({ page }) => {
    await openList(page, 'status=banned')
    const row = rowsOf(page).first()
    const id = await row.getAttribute('data-row-id')
    await row.locator('td').last().click()
    await expect(page).toHaveURL(new RegExp(`path=%2Fadmin%2Fusers%2F${id}`))
    await page.goBack()
    await expect(page.getByRole('button', { name: 'Remove filter Status: Banned' })).toBeVisible()
  })

  test('j and k move between rows, x and Shift+x select, the header goes mixed', async ({ page }) => {
    await openList(page)
    await page.locator('body').click({ position: { x: 5, y: 300 } })
    await page.keyboard.press('j')
    await page.keyboard.press('j')
    const rows = rowsOf(page)
    await expect(rows.nth(1).locator('[data-slot="admin-row-link"]')).toBeFocused()
    await page.keyboard.press('k')
    await expect(rows.nth(0).locator('[data-slot="admin-row-link"]')).toBeFocused()
    await page.keyboard.press('x')
    await page.keyboard.press('j')
    await page.keyboard.press('j')
    await page.keyboard.press('Shift+X')
    await expect(page.locator('[data-slot="admin-bulk-bar"]')).toContainText('3 selected')
    const header = page.getByRole('checkbox', { name: 'Select all on this page' })
    expect(await header.evaluate((input: HTMLInputElement) => input.indeterminate)).toBe(true)
    // Space on a row's link adds it too; Enter would open it.
    await page.keyboard.press('j')
    await page.keyboard.press('Space')
    await expect(page.locator('[data-slot="admin-bulk-bar"]')).toContainText('4 selected')
  })

  test('select the page, then every matching row', async ({ page }) => {
    await openList(page)
    await page.getByRole('checkbox', { name: 'Select all on this page' }).check()
    await expect(page.locator('[data-slot="admin-bulk-bar"]')).toContainText('50 selected')
    await page.getByRole('button', { name: 'Select all 2,481 users' }).click()
    await expect(page.locator('[data-slot="admin-bulk-bar"]')).toContainText('All 2,481 users are selected.')
    await page.getByRole('button', { name: 'Clear selection' }).click()
    await expect(page.locator('[data-slot="admin-bulk-bar"]')).toHaveCount(0)
  })
})

test.describe('phones', () => {
  test.skip(({ viewport }) => (viewport?.width ?? 0) >= 640, 'phones only')

  test('the table stacks into cards (still a table); Select mode, then taps select', async ({ page }) => {
    await openList(page)
    const table = page.getByRole('table', { name: 'Users' })
    await expect(table).toBeVisible()
    await expect(table.getByRole('columnheader').first()).toBeHidden()
    // Each card: title, second line, badge, and "Column: value" lines; rows are still rows.
    const first = rowsOf(page).first()
    await expect(first.getByRole('rowheader')).toBeVisible()
    await expect(first.locator('[data-label="Posts"]')).toBeVisible()
    await expect(first.locator('[data-label="Role"]')).toBeHidden()
    expect(await first.locator('[data-label="Posts"]').evaluate((cell) => getComputedStyle(cell, '::before').content)).toBe('"Posts: "')
    // A tap on the card opens the record, outside Select mode.
    // The title's link covers the card, so the tap lands on it.
    await first.locator('[data-label="Joined"]').click({ force: true })
    await expect(page).toHaveURL(/path=%2Fadmin%2Fusers%2Fu\d+/)
    await page.goBack()
    await expect(rowsOf(page).first()).toBeVisible()
    await page.getByRole('button', { name: 'Select', exact: true }).click()
    await rowsOf(page).nth(0).click()
    await rowsOf(page).nth(2).click()
    const bar = page.locator('[data-slot="admin-bulk-bar"]')
    await expect(bar).toContainText('2 selected')
    // Fixed at the bottom, once it has slid in.
    await expect
      .poll(async () => {
        const box = (await bar.boundingBox())!
        return Math.round(box.y + box.height)
      })
      .toBe(page.viewportSize()!.height)
    await expectAccessible(page)
  })

  test('sort is a compact button naming the current order; the filter menus fit on one line', async ({ page }) => {
    await openList(page)
    const sort = page.getByRole('combobox', { name: 'Sort: Joined, newest first' })
    await expect(sort).toBeAttached()
    await expect(page.locator('[data-slot="admin-sort-face"]')).toHaveText('Sort')
    const menus = page.locator('[data-slot="admin-filter-menus"]')
    const tops = await menus.locator(':scope > *').evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().top)))
    expect(new Set(tops).size).toBe(1)
    await sort.selectOption('name:asc')
    await expect(page).toHaveURL(/sort=name/)
    await expect(page.getByRole('combobox', { name: 'Sort: Name, A–Z' })).toBeAttached()
    await expectFitsScreen(page)
  })

  test('touch targets are at least 44 px', async ({ page }) => {
    await openList(page)
    for (const name of ['Select', 'Next page']) {
      const target = page.getByRole(name === 'Select' ? 'button' : 'link', { name, exact: true })
      expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
    expect((await rowsOf(page).first().boundingBox())!.height).toBeGreaterThanOrEqual(44)
  })
})
