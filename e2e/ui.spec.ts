import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectFitsScreen } from './helpers'

/**
 * kit/ui on kit/tokens, in a real browser: every theme in each scheme it has passes axe (WCAG 2.1 AA,
 * contrast included) at desktop and phone width with nothing wider than the screen; long labels
 * don't break the layout; the keyboard reaches everything with a visible ring; and on a touch
 * screen every control is at least 44 px.
 */
const THEMES = [
  ['neutral', 'light'],
  ['neutral', 'dark'],
  ['admin', 'light'],
  ['admin', 'dark'],
  ['nightcast', 'dark'],
  ['tidepool', 'light'],
  ['marigold', 'light'],
  ['marigold', 'dark'],
] as const

async function open(page: Page, query: string) {
  await page.goto(`/ui?${query}`)
  await page.getByRole('heading', { level: 1 }).waitFor()
}

for (const [theme, scheme] of THEMES) {
  test(`${theme} ${scheme}: accessible, fits the screen, passes its own contrast check`, async ({ page }) => {
    await open(page, `theme=${theme}&scheme=${scheme}`)
    await expect(page.getByTestId('contrast-report')).toContainText('0 errors')
    await expectAccessible(page)
    await expectFitsScreen(page)
  })
}

test('five scoped themes share one page, each with its own colours and radius', async ({ page }) => {
  await page.goto('/ui?view=themes')
  const columns = page.locator('[data-kit-theme]')
  await expect(columns).toHaveCount(5)
  const looks = await columns.evaluateAll((nodes) =>
    nodes.map((node) => {
      const button = node.querySelector('[data-slot="button"]')!
      return `${getComputedStyle(node).backgroundColor} ${getComputedStyle(button).backgroundColor} ${getComputedStyle(button).borderRadius}`
    }),
  )
  expect(new Set(looks).size).toBe(5)
  await expectAccessible(page)
  await expectFitsScreen(page)
})

test('labels 40% longer (as translations run) still fit', async ({ page }) => {
  await open(page, 'theme=tidepool&long=1')
  await expectFitsScreen(page)
  // No button clips its label.
  const clipped = await page
    .locator('[data-slot="button"]')
    .evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).length)
  expect(clipped).toBe(0)
})

test('the keyboard reaches controls in order, each with a visible ring', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'a keyboard test')
  await open(page, 'theme=neutral&scheme=light')
  const save = page.getByRole('button', { name: 'Save changes' })
  await save.focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(save).toBeFocused()
  const ring = await save.evaluate((node) => {
    const style = getComputedStyle(node)
    return { width: Number.parseFloat(style.outlineWidth), style: style.outlineStyle, offset: Number.parseFloat(style.outlineOffset) }
  })
  expect(ring).toEqual({ width: 2, style: 'solid', offset: 2 })
  // A label names and focuses its control; Space checks a box and flips a switch.
  await page.getByLabel('Display name').focus()
  await expect(page.getByLabel('Display name')).toBeFocused()
  const tips = page.getByRole('checkbox', { name: 'Tips and picks' })
  await tips.focus()
  await page.keyboard.press('Space')
  await expect(tips).toBeChecked()
  const mature = page.getByRole('switch', { name: 'Show mature content' })
  await mature.focus()
  await page.keyboard.press('Space')
  await expect(mature).toBeChecked()
  // The invalid field says so, and its error is its description.
  const email = page.getByLabel('Email')
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  await expect(email).toHaveAccessibleDescription('Enter a full email address.')
  // The card that is one link shows the ring on the card.
  await page.getByRole('link', { name: 'The whole card is one link' }).focus()
  const cardRing = await page.locator('[data-slot="card"][data-interactive]').evaluate((node) => getComputedStyle(node).outlineStyle)
  expect(cardRing).toBe('solid')
})

test('a busy button keeps its width and ignores presses', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'one width is enough')
  await open(page, 'theme=neutral&scheme=light')
  const busy = page.locator('[data-slot="button"][data-busy]')
  await expect(busy).toBeDisabled()
  await expect(busy).toHaveAttribute('aria-busy', 'true')
  const [label, button] = await busy.evaluate((node) => [
    node.querySelector('[data-slot="button-label"]')!.getBoundingClientRect().width,
    node.getBoundingClientRect().width,
  ])
  expect(button).toBeGreaterThan(label!)
  // The label is see-through, not hidden: the button keeps its name while it's busy.
  expect(await busy.locator('[data-slot="button-label"]').evaluate((node) => getComputedStyle(node).opacity)).toBe('0')
  await expect(busy).toHaveAccessibleName('Saving')
})

test('on a touch screen every control is at least 44 px', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'touch targets are a touch-screen rule')
  for (const theme of ['neutral', 'admin']) {
    await open(page, `theme=${theme}&scheme=light`)
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)
    const small = await page
      .locator(
        '[data-slot="button"]:not([data-variant="link"]), [data-slot="chip"], [data-slot="input"], [data-slot="native-select-control"], [data-slot="checkbox"], [data-slot="radio"], [data-slot="switch"]',
      )
      .evaluateAll((nodes) =>
        nodes
          .map((node) => {
            const box = node.getBoundingClientRect()
            // Small-looking controls (checkbox, radio, switch) carry their hit area in ::after.
            const hit = getComputedStyle(node, '::after')
            const width = Math.max(box.width, Number.parseFloat(hit.width) || 0)
            const height = Math.max(box.height, Number.parseFloat(hit.height) || 0)
            return {
              what: `${node.getAttribute('data-slot')} "${(node.textContent ?? '').trim().slice(0, 20)}"`,
              width: Math.round(width),
              height: Math.round(height),
            }
          })
          .filter((target) => target.height < 44 || target.width < 44),
      )
    expect(small, `${theme}: controls under 44 px`).toEqual([])
  }
})
