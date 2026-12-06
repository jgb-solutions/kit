import { expect, test, type Page } from '@playwright/test'
import { adsAfterContent, checkTouchTargets } from '../src/testing'
import { PAGES } from '../showcase/site'

/**
 * kit/ui's patterns for content sites, on the showcase's Patterns page: rows with arrows at the top
 * right, share buttons, posters and ad slots. What the browser does is the point here (scrolling,
 * `:has()`, the clipboard), so these also run in Firefox and WebKit.
 */
const BASE = 'http://127.0.0.1:4402'
const alive = (page: Page) => expect(page.locator('html[data-alive]')).toHaveCount(1)

async function open(page: Page) {
  await page.goto(`${BASE}/patterns/`)
  await alive(page)
}
const rail = (page: Page, title: string) => page.locator('[data-slot="rail"]').filter({ has: page.getByRole('heading', { name: title }) })

test('a row that overflows has its arrows at the top right, each disabled at its end, and no scrollbar', async ({ page }) => {
  await open(page)
  const row = rail(page, 'New this week')
  const track = row.locator('[data-slot="rail-track"]')
  const previous = row.getByRole('button', { name: 'Previous: New this week' })
  const next = row.getByRole('button', { name: 'Next: New this week' })

  await expect(next).toBeEnabled()
  await expect(previous).toBeDisabled()
  expect(await track.evaluate((el) => getComputedStyle(el).scrollbarWidth)).toBe('none')
  // Top right: the arrows sit above the row and end at its right edge.
  const [arrowBox, trackBox] = await Promise.all([next.boundingBox(), track.boundingBox()])
  expect(arrowBox!.y + arrowBox!.height).toBeLessThanOrEqual(trackBox!.y + 1)
  expect(Math.abs(arrowBox!.x + arrowBox!.width - (trackBox!.x + trackBox!.width))).toBeLessThanOrEqual(8)

  await next.click()
  await expect(previous).toBeEnabled()
  // The row glides there (instantly for people who ask for less motion).
  await expect.poll(() => track.evaluate((el) => el.scrollLeft)).toBeGreaterThan(50)
  // To the far end: the forward arrow gives up, the back one still works.
  await track.evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: 'instant' }))
  await expect(next).toBeDisabled()
  await previous.click()
  await expect(next).toBeEnabled()
})

test('a row that fits shows no arrows and keeps their space', async ({ page }) => {
  await open(page)
  const arrows = rail(page, 'A row that fits').locator('[data-slot="rail-arrows"]')
  await expect(arrows).toHaveAttribute('data-idle', '')
  await expect(arrows).toBeHidden()
  expect((await arrows.boundingBox())!.width).toBeGreaterThan(40)
})

test('a row is a list a keyboard can walk: Tab reaches each card, and the row follows the focus', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari tabs to links only with its "Press Tab to highlight each item" setting on')
  await open(page)
  const row = rail(page, 'New this week')
  await expect(row.getByRole('listitem')).toHaveCount(10)
  const links = row.locator('[data-slot="card-link"]')
  await links.first().focus()
  for (let step = 0; step < 9; step++) await page.keyboard.press('Tab')
  await expect(links.last()).toBeFocused()
  await expect(links.last()).toBeInViewport()
})

test('right to left: forward still means further along the row', async ({ page }) => {
  await open(page)
  await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'))
  const row = rail(page, 'New this week')
  const track = row.locator('[data-slot="rail-track"]')
  await expect(row.getByRole('button', { name: 'Next: New this week' })).toBeEnabled()
  await row.getByRole('button', { name: 'Next: New this week' }).click()
  await expect(row.getByRole('button', { name: 'Previous: New this week' })).toBeEnabled()
  await expect.poll(() => track.evaluate((el) => el.scrollLeft)).toBeLessThan(-50)
})

test('share buttons are plain links in the one order; copy says so', async ({ page, context, browserName }) => {
  await open(page)
  const share = page.locator('[data-slot="share"]').first()
  const networks = await share
    .locator('[data-slot="share-button"]')
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-network')))
  expect(networks.slice(0, 8)).toEqual(['whatsapp', 'facebook', 'x', 'telegram', 'pinterest', 'linkedin', 'email', 'copy'])
  await expect(share.getByRole('link', { name: 'Share on WhatsApp' })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/\?text=Morning%20Jazz%20https%3A%2F%2Fexample\.com/,
  )
  await expect(share.getByRole('link', { name: 'Share by email' })).toHaveAttribute('href', /^mailto:\?subject=Morning%20Jazz&body=/)
  // The icons come from the one file, and they drew.
  expect(
    await share
      .locator('svg use')
      .first()
      .evaluate((use) => (use as SVGUseElement).href.baseVal),
  ).toBe('/share-icons.svg#whatsapp')

  // Copy says so whichever way the browser allows it: its clipboard API, or a selected field.
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await share.getByRole('button', { name: 'Copy link' }).click()
  await expect(share.getByRole('status')).toHaveText('Link copied')
  // Only Chromium lets a test read the clipboard back.
  if (browserName === 'chromium')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://example.com/shows/morning-jazz')
})

test('on a phone the share buttons wrap into even rows: none is left alone on a line', async ({ page }, testInfo) => {
  test.skip(!['phone', 'iphone'].includes(testInfo.project.name), 'narrow screens')
  await open(page)
  for (const share of await page.locator('[data-slot="share"]').all()) {
    const tops = await share
      .locator('[data-slot="share-button"]')
      .evaluateAll((buttons) =>
        buttons
          .filter((button) => getComputedStyle(button).visibility !== 'hidden')
          .map((button) => Math.round(button.getBoundingClientRect().top)),
      )
    const rows = [...new Set(tops)].map((top) => tops.filter((value) => value === top).length)
    expect(rows.length, `rows of ${rows.join(' + ')}`).toBeLessThanOrEqual(2)
    expect(Math.max(...rows) - Math.min(...rows), `rows of ${rows.join(' + ')}`).toBeLessThanOrEqual(1)
  }
  // Where the browser has a share sheet, its button comes first.
  const sheet = page.locator('[data-slot="share"]').first().locator('[data-slot="share-sheet"]:not([data-pending])')
  if (await sheet.count()) {
    const first = await page.locator('[data-slot="share"]').first().locator('[data-slot="share-button"]').first().boundingBox()
    const box = await sheet.boundingBox()
    expect(box!.y).toBeLessThanOrEqual(first!.y)
    expect(box!.x).toBeLessThanOrEqual(first!.x)
  }
})

test('an ad slot shows the house ad until an ad fills it, at the same height', async ({ page }) => {
  await open(page)
  const slot = page.locator('[data-slot="ad-slot"]').first()
  const house = slot.locator('[data-slot="ad-house"]')
  await expect(slot).toHaveAccessibleName('Advertisement')
  await expect(house).toBeVisible()
  await expect(house).toContainText('Also from us')
  const before = (await slot.boundingBox())!.height
  expect(before).toBeGreaterThanOrEqual(250)

  // What an ad network does when it fills its element.
  await slot.locator('[data-slot="ad-frame"]').evaluate((frame) => {
    const unit = document.createElement('div')
    unit.setAttribute('data-slot', 'ad-unit')
    unit.innerHTML = '<ins data-ad-status="filled" style="display:block;width:300px;height:250px"></ins>'
    frame.append(unit)
  })
  await expect(house).toBeHidden()
  expect((await slot.boundingBox())!.height).toBe(before)
})

test('no ad comes before the content, and the check says so when one does', async ({ page }) => {
  await open(page)
  expect(await page.evaluate(adsAfterContent, {})).toEqual([])
  await page.evaluate(() => {
    const main = document.querySelector('main')!
    main.prepend(document.querySelector('[data-slot="ad-slot"]')!)
  })
  expect(await page.evaluate(adsAfterContent, {})).toEqual(['the first ad slot comes after 0 block(s) of content; 1 needed'])
})

test('a poster with no picture shows its initials in its shape', async ({ page }) => {
  await open(page)
  const poster = page.getByRole('img', { name: 'Paper Moon' })
  await expect(poster).toContainText('PM')
  const box = (await poster.boundingBox())!
  expect(box.height / box.width).toBeCloseTo(1.5, 1)
})

for (const info of PAGES) {
  test(`${info.path}: on a phone every control has a 44 px touch area and no text is under 12 px`, async ({ page }, testInfo) => {
    test.skip(!['phone', 'iphone'].includes(testInfo.project.name), 'touch screens')
    await page.goto(`${BASE}${info.path}`)
    await alive(page)
    // A link-style button reads as a link in a line of text, and follows the line like one.
    const report = await page.evaluate(checkTouchTargets, { within: 'header, main', ignore: '[data-variant="link"]' })
    expect(report.small, 'controls under 44 px').toEqual([])
    expect(report.covered, "buttons under a neighbour's touch area").toEqual([])
    expect(report.tiny, 'text under 12 px').toEqual([])
  })
}
