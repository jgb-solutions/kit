import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectFitsScreen } from './helpers'

/** The search box for Svelte and for React (kit/search/svelte, kit/search/react): the same page (playground/search), the same tests. */
for (const { framework, path, files, entry } of [
  { framework: 'Svelte', path: '/search', files: '/search-js/', entry: 'client.js' },
  { framework: 'React', path: '/search-react', files: '/search-react-js/', entry: 'react-client.js' },
])
  test.describe(framework, () => {
    // What the server drew and what the browser draws must be the same, too: React reports it as an error.
    const errors: string[] = []
    test.beforeEach(({ page }) => {
      errors.length = 0
      page.on('pageerror', (error) => errors.push(error.message))
    })
    test.afterEach(() => expect(errors).toEqual([]))

    async function open(page: Page, query = '') {
      await page.goto(`${path}${query}`)
      const box = page.getByRole('combobox', { name: 'Search' })
      await expect(box).toBeVisible()
      return box
    }
    const went = (page: Page) => page.getByTestId('went')
    const options = (page: Page) => page.getByRole('listbox').getByRole('option')

    test('suggestions by kind, the arrows through all of them, Enter opens', async ({ page }) => {
      const box = await open(page)
      await box.fill('mar')
      await expect(page.getByRole('group', { name: 'Songs' }).getByRole('option')).toHaveCount(5)
      await expect(options(page)).toHaveCount(10)
      await expect(page.getByRole('group', { name: 'Albums & EPs' })).toBeVisible()
      await box.press('ArrowUp')
      await expect(page.getByRole('option', { name: /Market Day/ })).toHaveAttribute('aria-selected', 'true')
      await box.press('ArrowDown')
      await box.press('ArrowDown')
      const second = page.getByRole('option', { name: /March of Lanterns/ })
      await expect(second).toHaveAttribute('aria-selected', 'true')
      await expect(box).toHaveAttribute('aria-activedescendant', (await second.getAttribute('id'))!)
      await box.press('Enter')
      await expect(went(page)).toHaveText('/song/march-of-lanterns')
      await expect(page.getByRole('listbox')).toHaveCount(0)
    })

    test('the filters: a click, Alt and a number, or the arrows once one has the focus; the choice goes with the search', async ({
      page,
    }) => {
      const box = await open(page)
      await box.fill('mar')
      const chip = (name: string) => page.getByRole('radio', { name })
      await chip('Artists').click()
      await expect(options(page)).toHaveCount(3)
      await expect(box).toBeFocused()
      await box.press('Alt+Digit4')
      await expect(chip('Albums')).toBeChecked()
      await expect(options(page)).toHaveCount(2)
      await box.press('Tab')
      await expect(chip('Albums')).toBeFocused()
      await page.keyboard.press('ArrowRight')
      await expect(chip('All')).toBeFocused()
      await page.keyboard.press('ArrowRight')
      await expect(chip('Artists')).toBeChecked()
      await box.focus()
      await box.press('Enter')
      await expect(went(page)).toHaveText('/search?q=mar&type=artist')
    })

    test('recent searches: listed when the box is empty, kept after a reload, removed one by one or all', async ({ page }) => {
      let box = await open(page)
      for (const term of ['marina', 'mars', 'maritime']) {
        await box.fill(term)
        await box.press('Enter')
      }
      box = await open(page)
      await box.click()
      const recent = page.getByRole('listbox', { name: 'Recent searches' }).getByRole('option')
      await expect(recent).toHaveCount(3)
      await expect(recent.first()).toContainText('maritime')
      await page.getByTitle('Remove “mars”').click()
      await expect(recent).toHaveCount(2)
      await expect(box).toBeFocused()
      await recent.last().click()
      await expect(went(page)).toHaveText('/search?q=marina')
      await box.fill('')
      await expect(recent).toHaveCount(2)
      await box.press('ArrowDown')
      await box.press('Delete')
      await expect(recent).toHaveCount(1)
      await box.fill('mars')
      await box.press('Enter')
      await box.fill('ma')
      // A Mac's delete key edits text first, and never goes on to the list
      for (let i = 0; i < 4; i++) await box.press('Backspace')
      await expect(recent).toHaveCount(2)
      await box.press('ArrowDown')
      await box.press('Backspace')
      await expect(recent).toHaveCount(1)
      await page.getByRole('button', { name: 'Clear all' }).click()
      await expect(page.getByRole('listbox')).toHaveCount(0)
    })

    test('icons: on a recent search’s kind, before the title and after "See all"; none unless the app gives them', async ({ page }) => {
      let box = await open(page)
      await box.fill('mar')
      const all = page.getByRole('link', { name: 'See all results for “mar”', exact: true })
      await expect(all.getByTestId('all-icon')).toBeVisible()
      await page.getByRole('radio', { name: 'Artists' }).click()
      await box.press('Enter')
      await box.fill('')
      await expect(page.getByTestId('recent-icon')).toBeVisible()
      const recent = page.getByRole('option', { name: 'mar Artists', exact: true })
      await expect(recent.locator('[data-slot="search-term-kind"] > svg')).toBeVisible()
      box = await open(page, '?plain')
      await box.click()
      await expect(page.getByRole('option')).toHaveCount(1)
      await expect(page.locator('[data-slot="search-term-kind"]')).toHaveCount(0)
      await expect(page.locator('[data-slot="search-heading"] svg')).toHaveCount(0)
      await box.fill('solo mar')
      await expect(page.locator('[data-slot="search-all"]')).toBeVisible()
      await expect(page.locator('[data-slot="search-all"] svg')).toHaveCount(0)
    })

    test('the field’s X clears it, pressed anywhere in its square', async ({ page }) => {
      const box = await open(page)
      await box.fill('mar')
      const { width, height } = (await box.boundingBox())!
      // The X is 24 px wide, 16 px and the border from the end. This is its left edge, beside the lines.
      await box.click({ position: { x: width - 38, y: height / 2 } })
      await expect(box).toHaveValue('')
    })

    test('Escape keeps the text, a press elsewhere closes, and "See all" searches', async ({ page }) => {
      const box = await open(page)
      await box.fill('mar')
      await expect(options(page).first()).toBeVisible()
      await box.press('Escape')
      await expect(page.getByRole('listbox')).toHaveCount(0)
      await expect(box).toHaveValue('mar')
      await box.press('ArrowDown')
      await expect(options(page).first()).toBeVisible()
      await page.mouse.click(5, page.viewportSize()!.height - 5)
      await expect(page.getByRole('listbox')).toHaveCount(0)
      await box.click()
      await page.getByRole('link', { name: 'See all results for “mar”' }).click()
      await expect(went(page)).toHaveText('/search?q=mar')
    })

    // Safari gives a clicked button or link no focus: if the field lost it, the pop-up would close before the click.
    test('a press on a button or a link of the pop-up leaves the focus in the field', async ({ page }) => {
      const box = await open(page)
      const press = async (target: ReturnType<Page['getByRole']>) => {
        await target.hover()
        await page.mouse.down()
        await expect(box).toBeFocused()
        await page.mouse.up()
      }
      await box.fill('mar')
      await press(page.getByRole('radio', { name: 'Artists' }))
      await press(page.getByRole('link', { name: 'See all results for “mar”' }))
      await expect(went(page)).toHaveText('/search?q=mar&type=artist')
      await box.fill('')
      await press(page.getByRole('button', { name: 'Clear all' }))
      await expect(options(page)).toHaveCount(0)
    })

    test('on a touch screen, the keyboard goes away when a page opens; elsewhere the cursor stays', async ({ page, isMobile }) => {
      const box = await open(page)
      for (const leave of [
        () => box.press('Enter'),
        () => options(page).first().click(),
        () => page.getByRole('link', { name: 'See all results for “mar”' }).click(),
      ]) {
        await box.fill('')
        await box.fill('mar')
        await expect(options(page).first()).toBeVisible()
        await expect(box).toBeFocused()
        await leave()
        await expect(options(page)).toHaveCount(0)
        if (isMobile) await expect(box).not.toBeFocused()
        else await expect(box).toBeFocused()
      }
      const results = await open(page, '?follow&q=mars')
      await results.fill('marina')
      await results.press('Enter')
      await expect(page.getByTestId('followed')).toHaveText('["marina"]')
      if (isMobile) await expect(results).not.toBeFocused()
      else await expect(results).toBeFocused()
    })

    // An iPhone leaves the focus in the field then, so only the tap itself says it.
    test('a tap beside the box closes the pop-up', async ({ page }) => {
      const box = await open(page)
      await box.fill('mar')
      await expect(options(page).first()).toBeVisible()
      const tap = (selector: string) => page.locator(selector).dispatchEvent('pointerup', { pointerType: 'touch', bubbles: true })
      await tap('[data-slot="search-kinds"]')
      await expect(options(page).first()).toBeVisible()
      await tap('h1')
      await expect(options(page)).toHaveCount(0)
      await expect(box).not.toBeFocused()
      await expect(box).toHaveValue('mar')
    })

    test('a screen reader hears how to remove a recent search, in each language', async ({ page }) => {
      for (const [language, label, hint] of [
        ['en', 'Search', 'Press Delete to remove it.'],
        ['fr', 'Rechercher', 'Appuyez sur Suppr pour la retirer.'],
        ['es', 'Buscar', 'Pulse Suprimir para quitarla.'],
      ] as const) {
        await page.goto(`${path}?lang=${language}`)
        const box = page.getByRole('combobox', { name: label })
        await box.fill('marina')
        await box.press('Enter')
        await box.fill('')
        await box.press('ArrowDown')
        const recent = options(page).first()
        await expect(recent).toHaveAttribute('aria-selected', 'true')
        await expect(recent).toHaveAccessibleDescription(hint)
        await box.press('Delete')
        await expect(options(page)).toHaveCount(0)
      }
    })

    test('a screen reader without a keyboard has a button to remove each recent search', async ({ page }) => {
      const box = await open(page)
      for (const term of ['marina', 'mars']) {
        await box.fill(term)
        await box.press('Enter')
      }
      await box.fill('')
      await expect(options(page)).toHaveCount(2)
      const button = page.getByRole('button', { name: 'Remove “marina”' })
      await expect(button).toHaveCount(1)
      // Nobody else sees it
      const hides = await button.evaluate((element) => {
        const { width, height } = element.parentElement!.getBoundingClientRect()
        return { size: [width, height], clip: getComputedStyle(element.parentElement!).clipPath }
      })
      expect(hides).toEqual({ size: [1, 1], clip: 'inset(50%)' })
      // As a screen reader presses it
      await button.dispatchEvent('click')
      await expect(options(page)).toHaveCount(1)
      await expect(options(page)).toContainText('mars')
      await expect(box).toBeFocused()
    })

    test('while it searches, when nothing is found and when it fails, it says so; Enter still searches', async ({ page }) => {
      const box = await open(page)
      await box.fill('slow mar')
      await expect(page.getByText('Searching…')).toBeVisible()
      await expect(options(page).first()).toBeVisible()
      await box.fill('zzz')
      await expect(page.getByText('Nothing found for “zzz”.')).toBeVisible()
      await box.fill('fail')
      await expect(page.getByText('Suggestions aren’t available right now. Press Enter to search.')).toBeVisible()
      await box.press('Enter')
      await expect(went(page)).toHaveText('/search?q=fail')
    })

    test('without the page’s JavaScript it is a plain form', async ({ page }) => {
      const box = await open(page, '?nojs')
      await box.fill('marina')
      await box.press('Enter')
      await expect(page).toHaveURL((url) => `${url.pathname}${url.search}` === `${path}?q=marina`)
      await expect(page.getByRole('combobox', { name: 'Search' })).toHaveValue('marina')
    })

    test('text typed before the page’s code ran is kept, and suggests', async ({ page }) => {
      let release = () => {}
      const held = new Promise<void>((resolve) => (release = resolve))
      await page.route(`**${files}${entry}`, async (route) => {
        await held
        await route.continue()
      })
      await page.goto(path, { waitUntil: 'commit' })
      const box = page.getByRole('combobox', { name: 'Search' })
      await box.pressSequentially('mar')
      release()
      await expect(options(page).first()).toBeVisible()
      await expect(box).toHaveValue('mar')
    })

    test('when the pop-up can’t be fetched, the box still searches', async ({ page }) => {
      await page.route(`**${files}**`, async (route) => {
        const response = await route.fetch()
        const popup = !route.request().url().endsWith(entry) && (await response.text()).includes('search-recent')
        return popup ? route.abort() : route.fulfill({ response })
      })
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      const box = await open(page)
      await box.pressSequentially('marina')
      await page.waitForTimeout(400)
      // What nobody sees is never chosen.
      await expect(box).toHaveAttribute('aria-expanded', 'false')
      await box.press('ArrowDown')
      await box.press('Enter')
      await expect(went(page)).toHaveText('/search?q=marina')
      await expect(page.getByRole('listbox')).toHaveCount(0)
      expect(errors).toEqual([])
    })

    test('one kind of result: no filters, no headings; a results page is told what is typed', async ({ page }) => {
      const box = await open(page, '?plain')
      await box.fill('solo mar')
      await expect(options(page)).toHaveCount(3)
      await expect(page.getByRole('radiogroup')).toHaveCount(0)
      await expect(page.getByRole('link', { name: 'See all 36 results for “solo mar”' })).toBeVisible()
      const results = await open(page, '?follow&q=mars')
      await expect(results).toHaveValue('mars')
      await results.fill('marina')
      await expect(page.getByTestId('followed')).toHaveText('["marina"]')
      await expect(page.getByRole('listbox')).toHaveCount(0)
    })

    test('the pop-up’s code loads on first use only', async ({ page }) => {
      const asked: string[] = []
      page.on('request', (request) => request.url().includes(files) && asked.push(request.url()))
      const box = await open(page)
      await page.waitForLoadState('networkidle')
      const before = asked.length
      await box.click()
      await expect.poll(() => asked.length).toBeGreaterThan(before)
    })

    for (const scheme of ['light', 'dark'] as const)
      test(`accessible and inside the screen, ${scheme}`, async ({ page }) => {
        const box = await open(page, `?scheme=${scheme}`)
        await expectAccessible(page)
        await box.fill('mar')
        await expect(options(page).first()).toBeVisible()
        await expectFitsScreen(page)
        await expectAccessible(page)
        await box.press('ArrowDown')
        await expectAccessible(page)
        await box.press('Enter')
        await box.fill('')
        await expect(page.getByRole('listbox', { name: 'Recent searches' })).toBeVisible()
        await expectAccessible(page)
      })

    test('@screenshots the search box: suggestions, a filter, recent searches', async ({ page }) => {
      for (const [name, width, height] of [
        ['desktop', 1280, 800],
        ['phone', 390, 844],
      ] as const)
        for (const scheme of ['light', 'dark'] as const) {
          await page.setViewportSize({ width, height })
          const box = await open(page, `?scheme=${scheme}`)
          const shot = (what: string) => page.screenshot({ path: `.screenshots/${path.slice(1)}/${what}-${name}-${scheme}.png` })
          await box.fill('mar')
          await expect(options(page).first()).toBeVisible()
          await box.press('ArrowDown')
          await shot('suggestions')
          await box.press('Alt+Digit2')
          await shot('filter')
          await box.press('Enter')
          await box.fill('marina')
          await box.press('Enter')
          await box.fill('')
          await expect(page.getByRole('listbox', { name: 'Recent searches' })).toBeVisible()
          await shot('recent')
        }
    })
  })
