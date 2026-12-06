import { expect, test, type Page } from '@playwright/test'
import { PAGES, SITE } from '../showcase/site'
import { expectAccessible, expectFitsScreen } from './helpers'

/**
 * The public showcase, built (scripts/build-showcase.ts) and served with its real headers
 * (showcase/serve.ts): every page is complete HTML before any script runs, has the tags a search
 * engine and a share card need, works under its Content-Security-Policy, passes axe and fits a
 * phone. Then what the browser adds: the theme, the scheme and the phone-size preview.
 */
const BASE = 'http://127.0.0.1:4402'

/** Console errors and uncaught exceptions: a blocked script or style (CSP) shows up here. */
function watch(page: Page): string[] {
  const problems: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(String(error)))
  return problems
}
const alive = (page: Page) => expect(page.locator('html[data-alive]')).toHaveCount(1)
/**
 * Where the page links and the theme controls are: in the header on a wide screen; on a narrow one,
 * in the drawer behind the Menu button (opened here if it isn't yet).
 */
async function controls(page: Page) {
  const button = page.locator('.site-menu-button')
  if (!(await button.isVisible())) return page.locator('.site-header')
  const menu = page.getByRole('dialog', { name: 'Menu' })
  if (!(await menu.isVisible())) await button.click()
  await expect(menu).toBeVisible()
  return menu
}

for (const info of PAGES) {
  test(`${info.path}: complete HTML from the server, with its SEO tags`, async ({ request }) => {
    const response = await request.get(`${BASE}${info.path}`)
    expect(response.status()).toBe(200)
    const html = await response.text()
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1)
    expect(html).toContain(`>${info.heading}</h1>`)
    expect(html).toContain(`<title>${info.title}</title>`)
    const description = /<meta name="description" content="([^"]+)">/.exec(html)?.[1] ?? ''
    expect(description.length).toBeGreaterThan(70)
    expect(description.length).toBeLessThan(200)
    expect(html).toContain(`<link rel="canonical" href="${SITE.origin}${info.path}">`)
    for (const tag of ['og:title', 'og:description', 'og:url', 'og:type', 'og:site_name'])
      expect(html, tag).toContain(`<meta property="${tag}" content="`)
    expect(html).toContain('<meta name="twitter:card" content="')
    // Structured data that parses.
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(
      (match) => JSON.parse(match[1]!) as { '@type': string },
    )
    expect(blocks.map((block) => block['@type'])).toEqual(info.id === 'home' ? ['WebSite', 'SoftwareSourceCode'] : ['BreadcrumbList'])
    // The content is in the HTML, not waiting for a script.
    expect(html).toContain('data-slot="')
    expect(html).toMatch(/<(section|div) class="demo-/)
    expect(html).not.toContain('noindex')
  })

  test(`${info.path}: works under its headers, passes axe, fits the screen`, async ({ page }) => {
    const problems = watch(page)
    const response = await page.goto(`${BASE}${info.path}`)
    expect(response!.headers()['content-security-policy']).toContain("default-src 'none'")
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(info.heading)
    await alive(page)
    await expect(page.locator('.site-footer .site-nav a[aria-current="page"]')).toHaveText(info.nav)
    await expectAccessible(page)
    await expectFitsScreen(page)
    expect(problems).toEqual([])
  })
}

test('the theme and scheme in the address are applied before the page comes alive, and pass axe', async ({ page }) => {
  const problems = watch(page)
  await page.goto(`${BASE}/components/?theme=marigold&scheme=dark`)
  await expect(page.locator('html')).toHaveAttribute('data-kit-theme', 'marigold')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await alive(page)
  await expect((await controls(page)).locator('select[name="theme"]')).toHaveValue('marigold')
  await expectAccessible(page)
  expect(problems).toEqual([])
})

test('choosing a theme changes the page at once and stays on the next page', async ({ page }) => {
  await page.goto(`${BASE}/`)
  await alive(page)
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  const neutral = await background()
  let panel = await controls(page)
  await panel.locator('select[name="theme"]').selectOption('nightcast')
  await expect(page.locator('html')).toHaveAttribute('data-kit-theme', 'nightcast')
  expect(await background()).not.toBe(neutral)
  // A theme with one scheme can't be forced into the other.
  await expect(panel.getByRole('button', { name: 'Light', exact: true })).toBeDisabled()
  await panel.getByRole('link', { name: 'Components' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Components')
  await expect(page.locator('html')).toHaveAttribute('data-kit-theme', 'nightcast')
  // The admin theme brings its compact density.
  await alive(page)
  panel = await controls(page)
  await panel.locator('select[name="theme"]').selectOption('admin')
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact')
  await panel.getByRole('button', { name: 'Dark', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expectAccessible(page)
})

test('on a phone the header is one row that stays in view, and the menu is a drawer', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'the narrow layout')
  await page.goto(`${BASE}/components/`)
  await alive(page)
  const header = page.locator('.site-header')
  expect((await header.boundingBox())!.height).toBeLessThanOrEqual(64)
  await expect(header.locator('.site-nav')).toBeHidden()
  // It stays at the top while the page scrolls.
  await page.evaluate(() => window.scrollTo(0, 1200))
  await expect.poll(async () => Math.round((await header.boundingBox())!.y)).toBe(0)
  const button = page.getByRole('button', { name: 'Menu' })
  await button.click()
  const menu = page.getByRole('dialog', { name: 'Menu' })
  await expect(menu).toBeVisible()
  expect(await menu.evaluate((node) => node.matches(':modal'))).toBe(true)
  await expect(menu.getByRole('link')).toHaveCount(PAGES.length)
  await expect(menu.locator('a[aria-current="page"]')).toHaveText('Components')
  await expect(menu.getByRole('button', { name: 'Phone size' })).toHaveCount(0)
  await expectAccessible(page)
  await expectFitsScreen(page)
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(button).toBeFocused()
})

test('phone size shows the same page in a frame as wide as a phone, without the site frame', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the preview is for wide screens')
  const problems = watch(page)
  await page.goto(`${BASE}/components/`)
  await alive(page)
  await page.getByRole('button', { name: 'Phone size' }).click()
  const frame = page.locator('.site-phone iframe')
  await expect(frame).toBeVisible()
  // The page inside is exactly as wide as a phone (the frame's border is outside that).
  expect(await frame.evaluate((node) => node.clientWidth)).toBe(390)
  const inside = page.frameLocator('.site-phone iframe')
  await expect(inside.getByRole('heading', { level: 2 }).first()).toBeVisible()
  await expect(inside.locator('.site-header')).toBeHidden()
  await expectAccessible(page)
  expect(problems).toEqual([])
})

test('overlays page: a dialog and a lazy menu open under the page’s policy', async ({ page }) => {
  const problems = watch(page)
  const response = await page.goto(`${BASE}/overlays/`)
  // The one page that allows inline <style> elements: UI SDK adds one at run time.
  expect(response!.headers()['content-security-policy']).toContain("style-src 'self' 'unsafe-inline'")
  await alive(page)
  await page.getByTestId('open-confirm').click()
  const dialog = page.getByRole('alertdialog', { name: 'Delete “Morning Jazz”?' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.getByTestId('open-menu').click()
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByTestId('open-rename').click()
  await expect(page.getByRole('dialog', { name: 'Rename the list' })).toBeVisible()
  expect(problems).toEqual([])
})

test('headers: the strict policy everywhere else, and hashed files cached for a year', async ({ request }) => {
  const home = await request.get(`${BASE}/`)
  const policy = home.headers()['content-security-policy']!
  expect(policy).toContain("style-src 'self';")
  expect(policy).not.toContain("style-src 'self' 'unsafe-inline'")
  expect(policy).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/=]+' https:\/\/static\.cloudflareinsights\.com/)
  expect(policy).toContain("frame-ancestors 'self'")
  expect(home.headers()['x-content-type-options']).toBe('nosniff')
  expect(home.headers()['strict-transport-security']).toContain('max-age=')
  const script = /<script type="module" src="(\/assets\/[^"]+)">/.exec(await home.text())![1]!
  const asset = await request.get(`${BASE}${script}`)
  expect(asset.status()).toBe(200)
  expect(asset.headers()['cache-control']).toBe('public, max-age=31536000, immutable')
})

test('robots.txt and the sitemap list every page; an unknown address is a real 404', async ({ request }) => {
  const robots = await (await request.get(`${BASE}/robots.txt`)).text()
  expect(robots).toContain(`Sitemap: ${SITE.origin}/sitemap.xml`)
  const sitemap = await (await request.get(`${BASE}/sitemap.xml`)).text()
  for (const info of PAGES) expect(sitemap).toContain(`<loc>${SITE.origin}${info.path}</loc>`)
  expect(sitemap.match(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g)).toHaveLength(PAGES.length)
  const missing = await request.get(`${BASE}/no-such-page/`)
  expect(missing.status()).toBe(404)
  const html = await missing.text()
  expect(html).toContain('<meta name="robots" content="noindex">')
  expect(html.match(/<h1[\s>]/g)).toHaveLength(1)
  expect(html).not.toContain('rel="canonical"')
  // A folder without its slash goes to the slash.
  const bare = await request.get(`${BASE}/components`, { maxRedirects: 0 })
  expect(bare.status()).toBe(308)
  expect(bare.headers()['location']).toBe('/components/')
})
