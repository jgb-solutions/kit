import { test, type Page } from '@playwright/test'

/**
 * Review screenshots of the new admin's list page for the owner, light and dark, desktop (1280) and
 * phone (390), plus a short recording of the list in use (desktop). Saved to SCREENSHOTS_DIR
 * (default .screenshots/admin). `bun --bun playwright test e2e/admin-list-screenshots.spec.ts`.
 */
const DIR = process.env.SCREENSHOTS_DIR ?? '.screenshots/admin'
const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } }
const ready = async (page: Page) => {
  await page.locator('[data-slot="admin-index"] [data-row-id]').filter({ visible: true }).first().waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
}

for (const scheme of ['light', 'dark'] as const)
  for (const [label, viewport] of Object.entries(sizes))
    test(`@screenshots admin list ${label} ${scheme}`, async ({ browser }) => {
      const phone = label === 'phone'
      const context = await browser.newContext({ viewport, hasTouch: phone, isMobile: phone })
      const page = await context.newPage()
      const shot = (name: string) => page.screenshot({ path: `${DIR}/list-${label}-${scheme}-${name}.png` })
      const base = `/admin-next?scheme=${scheme}&path=/admin/users`

      await page.goto(base)
      await page.waitForTimeout(150)
      await shot('1-first-load')
      await ready(page)
      await shot('2-list')

      await page.goto(`${base}&status=suspended,banned&sort=name`)
      await ready(page)
      await shot('3-filtered')

      // The previous rows stay, faded, with the loading bar, while the next ones load.
      await page.getByRole('combobox', { name: 'Role' }).selectOption('user')
      await page.waitForTimeout(240)
      await shot('4-refreshing')
      await ready(page)

      await page.goto(base)
      await ready(page)
      if (phone) await page.getByRole('button', { name: 'Select', exact: true }).click()
      for (const index of [0, 1, 2])
        await page.locator('[data-row-id]').filter({ visible: true }).nth(index).locator('[type="checkbox"]').click()
      await page.waitForTimeout(200)
      await shot('5-selected')
      if (!phone) {
        await page.getByRole('checkbox', { name: 'Select all on this page' }).check()
        await page.waitForTimeout(200)
        await shot('6-page-selected')
      }
      await page.locator('[data-slot="admin-bulk-bar"]').getByRole('button', { name: 'Suspend' }).click()
      await page.waitForTimeout(350)
      await shot('7-undo-toast')

      await page.goto(`${base}&q=zzz`)
      await page.getByText('No users found').filter({ visible: true }).waitFor()
      await shot('8-no-results')
      await context.close()
    })

test('@screenshots admin list recording', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: sizes.desktop,
    recordVideo: { dir: `${DIR}/video`, size: sizes.desktop },
  })
  const page = await context.newPage()
  const pause = (ms = 700) => page.waitForTimeout(ms)
  await page.goto('/admin-next?path=/admin/users&scheme=light')
  await ready(page)
  await pause()
  await page.getByRole('searchbox', { name: 'Search users' }).pressSequentially('ada', { delay: 140 })
  await pause(1200)
  await page.getByRole('combobox', { name: 'Status' }).selectOption('active')
  await pause(1200)
  await page.getByRole('button', { name: 'Remove filter Status: Active' }).click()
  await page.getByRole('button', { name: 'Clear all' }).click()
  await pause(1200)
  await page.keyboard.press('j')
  await pause(300)
  await page.keyboard.press('x')
  await pause(300)
  await page.keyboard.press('j')
  await page.keyboard.press('j')
  await pause(300)
  await page.keyboard.press('Shift+X')
  await pause(1000)
  await page.locator('[data-slot="admin-bulk-bar"]').getByRole('button', { name: 'Suspend' }).click()
  await pause(1500)
  await page.getByRole('button', { name: 'Undo' }).click()
  await pause(1200)
  await page.getByRole('link', { name: 'Next page' }).click()
  await pause(1200)
  await page.getByRole('button', { name: 'Posts' }).click()
  await pause(1200)
  await page.locator('[data-slot="admin-table"] tbody tr').nth(3).locator('td').last().click()
  await pause(900)
  await page.goBack()
  await pause(1200)
  await context.close()
})
