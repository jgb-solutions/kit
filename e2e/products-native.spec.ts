import { expect, test } from '@playwright/test'

/** kit/products/native on react-native-web (playground/products-native.tsx): the card with store badges. */
for (const width of [360, 390])
  test(`each badge opens its own store and the card opens the product, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    // On the web `Linking.openURL` is `window.open`: record every address asked for.
    await page.addInitScript(() => {
      const opened: string[] = []
      Object.assign(window, { opened, open: (url: string) => (opened.push(String(url)), null) })
    })
    await page.goto('/products-native?lang=fr')
    const opened = () => page.evaluate(() => (window as unknown as { opened: string[] }).opened.splice(0))
    const google = page.getByRole('link', { name: 'Téléchargez OnAir sur Google Play' })
    const amazon = page.getByRole('link', { name: 'Téléchargez OnAir sur l’Amazon Appstore' })
    const card = page.getByRole('link', { name: /^OnAir :/ })

    await google.click()
    expect(await opened()).toEqual(['https://play.google.com/store/apps/details?id=solutions.jgb.onair'])
    await amazon.click()
    expect(await opened()).toEqual(['https://www.amazon.com/dp/B0HXT5TVJM'])
    await card.click({ position: { x: 30, y: 30 } })
    expect(await opened()).toEqual(['onair://'])

    const [outer, first, second] = await Promise.all([card.boundingBox(), google.boundingBox(), amazon.boundingBox()])
    for (const badge of [first!, second!]) {
      expect(badge.height).toBeGreaterThanOrEqual(48)
      expect(badge.x).toBeGreaterThanOrEqual(outer!.x)
      expect(badge.x + badge.width).toBeLessThanOrEqual(outer!.x + outer!.width)
      expect(badge.y + badge.height).toBeLessThanOrEqual(outer!.y + outer!.height)
    }
    // At least 8 px of visible space, side by side or one under the other (each 40 px badge is centred in its 48 px).
    const gap = second!.y > first!.y ? second!.y + 4 - (first!.y + 44) : second!.x - (first!.x + first!.width)
    expect(gap).toBeGreaterThanOrEqual(8)
    // Left-aligned with the words.
    const words = await page.getByText('OnAir', { exact: true }).boundingBox()
    expect(Math.abs(first!.x - words!.x)).toBeLessThan(1)
  })
