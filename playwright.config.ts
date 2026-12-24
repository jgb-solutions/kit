import { defineConfig, devices } from '@playwright/test'

/**
 * The package's E2E tests run against the playground (playground/serve.ts): axe (WCAG 2.1 AA) in
 * light and dark, desktop and phone, no horizontal scrolling at 390 px, and each component's
 * behaviour. `bun run test:e2e`.
 */
const PORT = 4401
const SHOWCASE_PORT = 4402
const UPDATE_PORT = 4403
/** The tests of what the browser itself does: dialogs and drawers, the overlays next to them, and rows that scroll. */
const OVERLAY_TESTS = /(overlays|dialog|patterns)\.spec\.ts$/
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } }, grepInvert: /@screenshots/ },
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } }, grepInvert: /@screenshots/ },
    { name: 'screenshots', use: { ...devices['Desktop Chrome'] }, grep: /@screenshots/ },
    // Dialogs and drawers are the browser's own <dialog>, so the browsers themselves are under test:
    // the same overlay tests run again in Firefox and in WebKit (Safari's engine).
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1366, height: 900 } }, testMatch: OVERLAY_TESTS },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1366, height: 900 } }, testMatch: OVERLAY_TESTS },
    // The search box too: Safari moves the focus its own way when a button is pressed.
    {
      name: 'iphone',
      use: { ...devices['iPhone 15'] },
      testMatch: [OVERLAY_TESTS, /(search|update|theme)\.spec\.ts$/],
      grepInvert: /@screenshots/,
    },
  ],
  webServer: [
    {
      command: 'bun playground/serve.ts',
      url: `http://127.0.0.1:${PORT}/`,
      env: { PORT: String(PORT), NODE_ENV: 'production' },
      reuseExistingServer: !process.env.CI,
    },
    // The two builds of kit/update's test site (e2e/update.spec.ts).
    {
      command: 'bun playground/update/page.ts',
      url: `http://127.0.0.1:${UPDATE_PORT}/`,
      env: { PORT: String(UPDATE_PORT) },
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'bun playground/update/sveltekit/serve.ts',
      url: `http://127.0.0.1:${UPDATE_PORT + 1}/`,
      env: { PORT: String(UPDATE_PORT + 1) },
      reuseExistingServer: !process.env.CI,
    },
    // The public showcase, built and served as its host will serve it (e2e/showcase.spec.ts).
    {
      command: 'bun scripts/build-showcase.ts && bun showcase/serve.ts',
      url: `http://127.0.0.1:${SHOWCASE_PORT}/`,
      env: { PORT: String(SHOWCASE_PORT), NODE_ENV: 'production' },
      reuseExistingServer: !process.env.CI,
    },
  ],
})
