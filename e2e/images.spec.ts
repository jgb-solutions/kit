import { expect, test } from '@playwright/test'
import { expectNoOversizedImages, findOversizedImages } from '../src/testing/images'

/** kit/testing/images: flags a 1000 px file shown at 100 px, passes a 2x file, ignores SVG. */
const picture = (width: number, shown: number, extra = '') =>
  `<img id="i" ${extra} style="width:${shown}px;height:${shown}px" src="" />
   <script>
     const c = document.createElement('canvas'); c.width = ${width}; c.height = ${width}
     c.getContext('2d').fillRect(0, 0, 10, 10)
     document.getElementById('i').src = c.toDataURL('image/png')
   </script>`

test('reports an oversized image with its sizes', async ({ page }) => {
  await page.setContent(picture(1000, 100))
  await expect.poll(() => page.evaluate(() => (document.getElementById('i') as HTMLImageElement).naturalWidth)).toBe(1000)
  const found = await findOversizedImages(page)
  expect(found.map(({ natural, shown, ratio }) => ({ natural, shown, ratio }))).toEqual([{ natural: 1000, shown: 100, ratio: 10 }])
  await expect(expectNoOversizedImages(page)).rejects.toThrow(/1000 px wide, shown at 100 px/)
})

test('passes a 2x file', async ({ page }) => {
  await page.setContent(picture(200, 100))
  await expect.poll(() => page.evaluate(() => (document.getElementById('i') as HTMLImageElement).naturalWidth)).toBe(200)
  await expectNoOversizedImages(page)
})

test('leaves SVGs out, and the ignore option skips a source', async ({ page }) => {
  await page.setContent(
    `<img id="s" style="width:10px" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='900' height='900'%3E%3C/svg%3E">${picture(1000, 100)}`,
  )
  await expect.poll(() => page.evaluate(() => (document.getElementById('s') as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await expect.poll(() => page.evaluate(() => (document.getElementById('i') as HTMLImageElement).naturalWidth)).toBe(1000)
  expect(await findOversizedImages(page, { ignore: /^data:image\/png/ })).toEqual([])
})
