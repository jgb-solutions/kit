import { expect, test } from 'bun:test'
import { siteTheme, THEME_TEXT, THEMES } from './theme'

/** The browser's part is in e2e/theme.spec.ts. */
test('on the server there is no choice', () => {
  expect(siteTheme({ key: 'site:theme' }).get()).toBe('system')
})

test('a key that could leave its quotes is refused', () => {
  for (const key of ['', 'a"b', 'a b', '</script>', "a'b", 'a\\b', 'a\nb']) expect(() => siteTheme({ key })).toThrow('kit/theme')
})

test('the script is one fixed text for a key, so a policy can name its hash', () => {
  expect(siteTheme({ key: 'site:theme' }).script).toBe(siteTheme({ key: 'site:theme' }).script)
  expect(siteTheme({ key: 'site:theme' }).script).not.toMatch(/[<>&]/)
})

/** What the script does with what the browser kept. */
function run(kept: () => string | null) {
  const root = { dataset: {} as Record<string, string> }
  new Function('document', 'localStorage', siteTheme({ key: 'site:theme' }).script)({ documentElement: root }, { getItem: kept })
  return root.dataset['theme']
}
test('the script sets a choice, and only a known one', () => {
  expect(run(() => 'dark')).toBe('dark')
  expect(run(() => 'light')).toBe('light')
  for (const other of [null, 'system', 'DARK', '"><b>']) expect(run(() => other)).toBeUndefined()
  expect(
    run(() => {
      throw new Error('blocked')
    }),
  ).toBeUndefined()
})

test('three languages name every button', () => {
  for (const text of Object.values(THEME_TEXT)) for (const theme of THEMES) expect(text[theme]).not.toBe('')
})
