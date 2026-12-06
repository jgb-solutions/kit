#!/usr/bin/env bun
/**
 * Draws the showcase's share image (showcase/public/og.png, 1200×630) from the kit's own components,
 * with a headless Chromium. Run it by hand after the look changes, and commit the picture:
 * `bun run showcase:og`. Needs Playwright's Chromium (`bunx --bun playwright install chromium`).
 */
import { Glob } from 'bun'
import { chromium } from '@playwright/test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { specimenCss } from '../playground/specimens'
import { SHARE_IMAGE_CSS, ShareImage } from '../showcase/og'

const sheets = [...new Glob('*.css').scanSync({ cwd: 'src/ui/styles' })].sort()
const css = [
  specimenCss({ theme: 'neutral', scoped: true }),
  ...(await Promise.all(sheets.map((name) => Bun.file(`src/ui/styles/${name}`).text()))),
  await Bun.file('playground/ui.css').text(),
  SHARE_IMAGE_CSS,
].join('\n')
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${css}</style></head><body>${renderToStaticMarkup(createElement(ShareImage))}</body></html>`

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
  await page.setContent(html)
  await page.screenshot({ path: 'showcase/public/og.png', type: 'png' })
} finally {
  await browser.close()
}
console.log('✓ showcase/public/og.png')
