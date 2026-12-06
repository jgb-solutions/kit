import { expect, test, type Page } from '@playwright/test'
import { adsAfterContent } from '../src/testing'

/**
 * kit/ui's search results page, on the showcase's Patterns page: the answer first, groups after it,
 * the searched words marked, a row that is one link, and the page's width used on a wide screen.
 */
const BASE = 'http://127.0.0.1:4402'
const narrow = (name: string) => ['phone', 'iphone'].includes(name)

async function open(page: Page) {
  await page.goto(`${BASE}/patterns/`)
  await expect(page.locator('html[data-alive]')).toHaveCount(1)
  return page.locator('[data-slot="results"]')
}

test('the top result comes first, above every group, and says why it is there', async ({ page }) => {
  const results = await open(page)
  const top = results.locator('[data-slot="top-result"]')
  await expect(top).toContainText('Top result')
  await expect(top.getByRole('heading', { level: 2 })).toHaveText('Paper Moon')
  const [topBox, groupBox] = await Promise.all([top.boundingBox(), results.locator('[data-slot="result-group"]').first().boundingBox()])
  expect(topBox!.y + topBox!.height).toBeLessThanOrEqual(groupBox!.y)
})

test('the searched word is marked wherever it occurs, in titles and in the line that explains a match', async ({ page }) => {
  const results = await open(page)
  const marks = results.locator('mark[data-slot="highlight"]')
  expect(await marks.count()).toBeGreaterThanOrEqual(7)
  for (const text of await marks.allTextContents()) expect(text.toLowerCase()).toBe('moon')
  // A list whose title doesn't hold the word shows the line that does.
  const row = results.getByRole('listitem').filter({ hasText: 'Top 10 Films Set in Space' })
  await expect(row.locator('[data-slot="result-item-match"]')).toContainText('#4 Moon (2009)')
})

test('a result is one link: a press anywhere on its row follows it, and its heading is the link', async ({ page }) => {
  const results = await open(page)
  const row = results.getByRole('listitem').filter({ hasText: 'Top 10 Night Hikes' })
  await expect(row.getByRole('link')).toHaveCount(1)
  await row.scrollIntoViewIfNeeded()
  const box = (await row.boundingBox())!
  // The far end of the row, away from the words.
  await page.mouse.click(box.x + box.width - 6, box.y + box.height / 2)
  await expect(page).toHaveURL(/#results$/)
})

test('the top result’s buttons stay their own targets above its link', async ({ page }) => {
  const results = await open(page)
  const button = results.locator('[data-slot="top-result"]').getByRole('button', { name: 'Where to watch' })
  await button.scrollIntoViewIfNeeded()
  const box = (await button.boundingBox())!
  const hit = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x!, y!)?.closest('button')?.textContent,
    [box.x + box.width / 2, box.y + box.height / 2],
  )
  expect(hit).toContain('Where to watch')
})

test('rows sit two side by side on a wide screen and one per line on a phone', async ({ page }, testInfo) => {
  const results = await open(page)
  const rows = results.locator('[data-slot="result-list"][data-layout="rows"] > li')
  const tops = await rows.evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().top)))
  expect(tops).toHaveLength(4)
  if (narrow(testInfo.project.name)) expect(new Set(tops).size).toBe(4)
  else expect(new Set(tops).size).toBe(2)
})

test('no ad comes before the third result', async ({ page }) => {
  await open(page)
  const options = { before: 3, content: '[data-slot="result-item"]' }
  expect(await page.evaluate(adsAfterContent, options)).toEqual([])
  await page.evaluate(() => document.querySelector('[data-slot="result-list"]')!.before(document.querySelector('[data-slot="ad-slot"]')!))
  expect(await page.evaluate(adsAfterContent, options)).toEqual(['the first ad slot comes after 0 block(s) of content; 3 needed'])
})
