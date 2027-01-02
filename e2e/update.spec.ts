import { expect, test as base, type Page } from '@playwright/test'

/**
 * kit/update, with a site's two real builds (playground/update): a tab opened with build a, then build b goes live. The
 * second build's data has a renamed field, on which the first one's song page breaks.
 */
const SITES = { 'TanStack Router': 'http://127.0.0.1:4403', SvelteKit: 'http://127.0.0.1:4404' }
/** The address of a song's data, on either site. */
const SONG_DATA = /\/api\/song\/\w+|\/song\/\w+\/__data\.json/

interface TabWindow {
  views: string[]
  player: HTMLAudioElement
  stops: string[]
}

const test = base.extend<{ tab: Tab; site: string }>({
  site: '',
  tab: async ({ page, site }, use) => {
    const tab = new Tab(page, site)
    await tab.open()
    await use(tab)
  },
})

class Tab {
  loads = 0
  constructor(
    readonly page: Page,
    readonly site: string,
  ) {
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) this.loads++
    })
  }
  async open() {
    await this.page.goto(this.site)
    await expect(this.heading).toHaveText('Home')
    // The page's code runs: it has counted its first page.
    await expect.poll(() => this.views()).toEqual(['/'])
    this.loads = 0
  }
  get heading() {
    return this.page.getByRole('heading', { level: 1 })
  }
  get note() {
    return this.page.locator('[data-slot="update-note"]')
  }
  /** `keep: 'a'`: an edge goes on answering with the old build's pages and data. */
  async deploy(build: 'a' | 'b', keep?: 'a') {
    const cookies = [{ name: 'build', value: build, url: this.site }, ...(keep ? [{ name: 'keep', value: keep, url: this.site }] : [])]
    await this.page.context().addCookies(cookies)
  }
  /** The tab goes behind another one, and comes back. */
  async leaveAndReturn() {
    for (const hidden of [true, false])
      await this.page.evaluate((value) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => value })
        document.dispatchEvent(new Event('visibilitychange'))
      }, hidden)
  }
  /** The old build's files are gone from the server, until the page is loaded in full. */
  async removeOldCode() {
    let gone = true
    this.page.on('request', (request) => void (request.isNavigationRequest() && (gone = false)))
    await this.page.route(/\/(assets|immutable)\//, (route) => (gone ? route.fulfill({ status: 404, body: '' }) : route.fallback()))
  }
  song(name: string) {
    return this.page.getByRole('link', { name: `Song ${name}` })
  }
  async expectBuild(build: 'a' | 'b') {
    await expect(this.page.getByText(`Tidepool Radio, build ${build}`)).toBeVisible()
  }
  /** The pages counted by this load of the site, as analytics and ads would. */
  views() {
    return this.page.evaluate(() => (window as unknown as TabWindow).views)
  }
  async play() {
    await this.page.getByRole('button', { name: 'Play' }).click()
    await expect(this.page.getByRole('button', { name: 'Pause' })).toBeVisible()
    await this.page.evaluate(() => {
      const tab = window as unknown as TabWindow
      tab.stops = []
      for (const type of ['pause', 'emptied', 'error']) tab.player.addEventListener(type, () => tab.stops.push(type))
    })
  }
  /** The sound went on all along, in the same page. */
  async expectSound() {
    expect(await this.page.evaluate(() => (window as unknown as TabWindow).stops)).toEqual([])
    expect(await this.page.evaluate(() => (window as unknown as TabWindow).player.paused)).toBe(false)
    expect(this.loads).toBe(0)
  }
}

for (const [name, site] of Object.entries(SITES))
  test.describe(name, () => {
    test.use({ site })

    test('nothing new: page changes stay in the page', async ({ tab }) => {
      await tab.leaveAndReturn()
      await tab.song('one').click()
      await expect(tab.heading).toHaveText('Song one, from a')
      await tab.page.goBack()
      await expect(tab.heading).toHaveText('Home')
      expect(tab.loads).toBe(0)
      await expect(tab.note).toHaveCount(0)
    })

    test('back to the tab with a new version out: it loads at once', async ({ tab }) => {
      await tab.deploy('b')
      await tab.leaveAndReturn()
      await tab.expectBuild('b')
      expect(tab.loads).toBe(1)
    })

    test('the first click after a deploy: one full load, and the old build draws and counts nothing', async ({ tab }) => {
      // Looked a moment ago, so only the data tells.
      await tab.song('one').click()
      await expect(tab.heading).toHaveText('Song one, from a')
      await tab.deploy('b')
      await tab.page.evaluate(() =>
        addEventListener('pagehide', () => (sessionStorage['left'] = JSON.stringify((window as unknown as TabWindow).views))),
      )
      await tab.song('two').click()
      await expect(tab.heading).toHaveText('Song two, from b')
      expect(tab.loads).toBe(1)
      await tab.expectBuild('b')
      expect(await tab.page.evaluate(() => sessionStorage['left'] as string)).toBe('["/","/song/one"]')
      expect(await tab.views()).toEqual(['/song/two'])
      await tab.page.goBack()
      await expect(tab.heading).toHaveText('Song one, from b')
    })

    test('a new version found on the timer: nothing shows, and the next page change loads in full', async ({ page, site }) => {
      await page.clock.install()
      const tab = new Tab(page, site)
      await tab.open()
      await tab.deploy('b')
      const looked = page.waitForResponse(/version\.json/)
      await page.clock.runFor(5 * 60_000)
      await looked
      await expect(tab.note).toHaveCount(0)
      expect(tab.loads).toBe(0)
      await tab.song('one').click()
      await expect(tab.heading).toHaveText('Song one, from b')
      expect(tab.loads).toBe(1)
      // The full load is one step in the history, like any page change.
      await page.goBack()
      await expect(tab.heading).toHaveText('Home')
    })

    // Only SvelteKit's pages come drawn by the server here.
    if (name === 'SvelteKit')
      test('Back, pressed while the new version is on screen but its code is still loading, and once more', async ({ tab }) => {
        for (const id of ['one', 'two']) {
          await tab.song(id).click()
          await expect(tab.heading).toHaveText(`Song ${id}, from a`)
        }
        await tab.deploy('b')
        // Its code under a new address for each load: WebKit takes a reloaded page's from memory, which nothing here can hold.
        let load = 0
        await tab.page.route(
          (url) => /^\/song\/\w+$/.test(url.pathname),
          async (route) => {
            const answer = await route.fetch()
            await route.fulfill({ response: answer, body: (await answer.text()).replaceAll(/entry\/start\.[\w-]+\.js/g, `$&?${++load}`) })
          },
        )
        /** Lets the code of the page on screen through. */
        let start = () => {}
        let held = 0
        await tab.page.route(/\/immutable\/entry\/start/, async (route) => {
          held++
          await new Promise<void>((resolve) => (start = resolve))
          await route.fallback()
        })
        await tab.song('three').click()
        let back = 0
        for (const [shown, before] of [
          ['three', 'two'],
          ['two', 'one'],
        ]) {
          await expect(tab.heading).toHaveText(`Song ${shown}, from b`)
          const count = ++back
          await expect.poll(() => held).toBe(count)
          await tab.page.evaluate(() => history.back())
          await expect(tab.page).toHaveURL(`${tab.site}/song/${before}`)
          start()
        }
        await expect(tab.heading).toHaveText('Song one, from b')
        expect(tab.loads).toBe(3)
        await expect.poll(() => held).toBe(3)
        start()
        await expect.poll(() => tab.views()).toEqual(['/song/one'])
        // From here SvelteKit hears it, and nothing loads in full any more.
        await tab.page.goBack()
        await expect(tab.heading).toHaveText('Home')
        expect(tab.loads).toBe(3)
      })

    test('it looks at most once a minute', async ({ tab }) => {
      let looks = 0
      tab.page.on('request', (request) => void (request.url().includes('/version.json?') && looks++))
      for (let i = 0; i < 4; i++) await tab.leaveAndReturn()
      await tab.song('one').click()
      await expect(tab.heading).toHaveText('Song one, from a')
      expect(looks).toBe(1)
    })

    test('text in a form: the note, and the text stays', async ({ tab }) => {
      await tab.page.getByLabel('Message').fill('Dear Mara')
      await tab.deploy('b')
      await tab.leaveAndReturn()
      await expect(tab.note).toContainText('A new version is ready.')
      await expect(tab.page.getByLabel('Message')).toHaveValue('Dear Mara')
      expect(tab.loads).toBe(0)
      await tab.page.getByRole('button', { name: 'Update' }).click()
      await tab.expectBuild('b')
    })

    test('a page that breaks while something plays: the page before it comes back, with the note, and the sound goes on', async ({
      tab,
    }) => {
      await tab.play()
      await tab.deploy('b')
      await tab.song('one').click()
      await expect(tab.note).toContainText('Update to open this page.')
      await expect(tab.note).toContainText('The sound will stop.')
      await expect(tab.heading).toHaveText('Home')
      await expect(tab.page).toHaveURL(`${tab.site}/`)
      await expect(tab.page.getByText('Something went wrong')).toHaveCount(0)
      await tab.expectSound()
      // Another one breaks the same way.
      await tab.song('two').click()
      await expect(tab.heading).toHaveText('Home')
      await tab.expectSound()
      // The button opens the page that was asked for.
      await tab.page.getByRole('button', { name: 'Update' }).click()
      await expect(tab.heading).toHaveText('Song two, from b')
      expect(tab.loads).toBe(1)
    })

    test('its code is gone while something plays: the same, and never a full load', async ({ tab }) => {
      await tab.play()
      await tab.deploy('b')
      await tab.removeOldCode()
      await tab.song('one').click()
      await expect(tab.note).toContainText('Update to open this page.')
      await expect(tab.heading).toHaveText('Home')
      await expect(tab.page).toHaveURL(`${tab.site}/`)
      await tab.expectSound()
    })

    test('its code is gone, and nothing plays: one full load', async ({ tab }) => {
      await tab.deploy('b')
      await tab.removeOldCode()
      await tab.song('one').click()
      await expect(tab.heading).toHaveText('Song one, from b')
      expect(tab.loads).toBe(1)
    })

    test('its code is gone while something plays: the page after it opens as usual', async ({ tab }) => {
      await tab.play()
      await tab.deploy('b')
      await tab.removeOldCode()
      for (const name of ['one', 'two']) {
        await tab.song(name).click()
        await expect(tab.note).toContainText('Update to open this page.')
        await expect(tab.heading).toHaveText('Home')
        await expect(tab.page).toHaveURL(`${tab.site}/`)
      }
      await tab.page.getByRole('button', { name: 'Update' }).click()
      await expect(tab.heading).toHaveText('Song two, from b')
      expect(tab.loads).toBe(1)
    })

    test('the same after a move inside the page: the page stays', async ({ tab }) => {
      await tab.play()
      await tab.deploy('b')
      await tab.removeOldCode()
      await tab.page.evaluate(() => void (location.hash = 'part'))
      await tab.song('one').click()
      await expect(tab.note).toContainText('Update to open this page.')
      await tab.page.waitForTimeout(500)
      await expect(tab.heading).toHaveText('Home')
      await tab.expectSound()
    })

    if (name !== 'SvelteKit')
      test('the first page breaks while something plays: its error shows, never an empty page', async ({ page, tab }) => {
        await page.goto(`${tab.site}/song/one`)
        tab.loads = 0
        await expect(tab.heading).toHaveText('Song one, from a')
        await tab.play()
        await tab.deploy('b')
        await page.evaluate(() => (window as unknown as { router: { invalidate: () => Promise<void> } }).router.invalidate())
        await expect(tab.heading).toHaveText('Something went wrong')
        await expect(tab.note).toContainText('Update to open this page.')
        await tab.expectSound()
      })

    test('two pages that both break while something plays: it stops there, and Back still works', async ({ tab }) => {
      await tab.song('one').click()
      await expect(tab.heading).toHaveText('Song one, from a')
      await tab.play()
      await tab.deploy('b')
      let asked = 0
      tab.page.on('request', (request) => void (SONG_DATA.test(request.url()) && asked++))
      await tab.song('two').click()
      await expect(tab.note).toContainText('Update to open this page.')
      await expect(tab.page).toHaveURL(`${tab.site}/song/one`)
      await tab.page.waitForTimeout(1500)
      expect(asked).toBeLessThanOrEqual(3)
      await tab.expectSound()
      await tab.page.goBack()
      await expect(tab.heading).toHaveText('Home')
      await tab.expectSound()
    })

    if (name !== 'SvelteKit') {
      /** The new server has none of the old build's functions: TanStack Start's own answer. */
      const takeFunctions = async (tab: Tab) => {
        let gone = true
        tab.page.on('request', (request) => void (request.isNavigationRequest() && (gone = false)))
        const json = { error: { message: 'Server function info not found for 1f2e' } }
        await tab.page.route(SONG_DATA, (route) => (gone ? route.fulfill({ status: 500, json }) : route.fallback()))
      }

      test('a server function that is gone: one full load', async ({ tab }) => {
        await tab.deploy('b')
        await takeFunctions(tab)
        await tab.song('one').click()
        await expect(tab.heading).toHaveText('Song one, from b')
        expect(tab.loads).toBe(1)
      })

      test('a server function that is gone while something plays: the note, and the sound goes on', async ({ tab }) => {
        await tab.play()
        await tab.deploy('b')
        await takeFunctions(tab)
        await tab.song('one').click()
        await expect(tab.note).toContainText('Update to open this page.')
        await expect(tab.heading).toHaveText('Home')
        await tab.expectSound()
      })
    }

    if (name === 'SvelteKit')
      test('a page fetched ahead that fails moves nobody', async ({ tab }) => {
        await tab.deploy('b')
        await tab.removeOldCode()
        const failed = tab.page.waitForResponse((answer) => answer.status() === 404)
        await tab.song('three').hover()
        await failed
        await tab.page.waitForTimeout(500)
        await expect(tab.heading).toHaveText('Home')
        expect(tab.loads).toBe(0)
      })

    test('the note, once closed, comes back when a page breaks', async ({ tab }) => {
      await tab.play()
      await tab.deploy('b')
      await tab.leaveAndReturn()
      await expect(tab.note).toContainText('A new version is ready.')
      await tab.page.getByRole('button', { name: 'Close' }).click()
      await expect(tab.note).toHaveCount(0)
      await tab.leaveAndReturn()
      await expect(tab.note).toHaveCount(0)
      await tab.song('one').click()
      await expect(tab.note).toContainText('Update to open this page.')
      await tab.expectSound()
    })

    test('an edge that keeps the old pages and data: one full load, then the site works as it is', async ({ tab }) => {
      await tab.deploy('b', 'a')
      await tab.leaveAndReturn()
      await expect.poll(() => tab.loads).toBe(1)
      await expect(tab.heading).toHaveText('Home')
      for (const name of ['one', 'two', 'three']) {
        await tab.leaveAndReturn()
        await tab.song(name).click()
        await expect(tab.heading).toHaveText(`Song ${name}, from a`)
      }
      expect(tab.loads).toBe(1)
    })

    // SvelteKit's pages come with their data, so the full load is enough there.
    const kept = name === 'SvelteKit' ? 'Song one, from b' : 'Something went wrong'
    test('new code, and data the edge kept from the old build: one full load, never more', async ({ tab }) => {
      await tab.deploy('b')
      await tab.leaveAndReturn()
      await tab.expectBuild('b')
      tab.loads = 0
      await tab.page.route(SONG_DATA, async (route) => {
        const headers = { ...(await route.request().allHeaders()), cookie: 'build=a' }
        await route.fulfill({ response: await route.fetch({ headers }) })
      })
      await tab.song('one').click()
      await expect(tab.heading).toHaveText(kept)
      expect(tab.loads).toBe(1)
      await expect(tab.note).toHaveCount(0)
    })

    test('a page that breaks without a new version: the error page, and no load', async ({ tab }) => {
      await tab.page.route(SONG_DATA, async (route) => {
        const answer = await route.fetch()
        await route.fulfill({ response: answer, body: (await answer.text()).replace('"title"', '"gone"') })
      })
      await tab.song('one').click()
      await expect(tab.heading).toHaveText('Something went wrong')
      expect(tab.loads).toBe(0)
    })

    test('without storage it never loads by itself, so it can’t loop', async ({ page, site }) => {
      await page.addInitScript(() =>
        Object.defineProperty(window, 'sessionStorage', {
          get() {
            throw new Error('blocked')
          },
        }),
      )
      const tab = new Tab(page, site)
      await tab.open()
      await tab.deploy('b')
      await tab.leaveAndReturn()
      await tab.song('one').click()
      await expect(tab.heading).toHaveText('Something went wrong')
      expect(tab.loads).toBe(0)
    })

    test('a version file that fails, or says nothing, changes nothing', async ({ tab }) => {
      await tab.page.route('**/version.json?*', (route) =>
        route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Not found</h1>' }),
      )
      await tab.leaveAndReturn()
      await tab.song('one').click()
      await expect(tab.heading).toHaveText('Song one, from a')
      expect(tab.loads).toBe(0)
    })
  })
