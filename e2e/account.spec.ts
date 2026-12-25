import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectFitsScreen } from './helpers'

/** kit/account in both review themes (Nightcast dark, Tidepool light): WCAG 2.1 AA, phone widths, behaviour. */
async function openAccount(page: Page, theme: 'nightcast' | 'tidepool', view: string) {
  await page.goto(`/account?theme=${theme}&view=${view}`)
  await expect(page.locator('.jac-root')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
}

for (const theme of ['nightcast', 'tidepool'] as const) {
  for (const view of [
    'sign-in',
    'sign-up',
    'sign-up-no-email',
    'address',
    'recovery',
    'account',
    'account-google',
    'account-removed',
    'account-passkey',
  ] as const) {
    test(`${view} (${theme}) is accessible and fits the screen`, async ({ page }) => {
      await openAccount(page, theme, view)
      await expectAccessible(page)
      await expectFitsScreen(page)
    })
  }
}

test('sign-in shows the app’s words for a refusal, as an alert, and lets the person try again', async ({ page }) => {
  await openAccount(page, 'nightcast', 'sign-in')
  await page.getByLabel('Username or email').fill('ada')
  await page.getByLabel('Password', { exact: true }).fill('wrong')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Wrong username, email or password.')
  // The fields keep what was typed (no form action reset).
  await expect(page.getByLabel('Username or email')).toHaveValue('ada')
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled()
  // The error sits right above the fields, and the focus is back in the password field.
  const alertBox = await page.getByRole('alert').boundingBox()
  const loginBox = await page.getByLabel('Username or email').boundingBox()
  expect(alertBox!.y).toBeLessThan(loginBox!.y)
  expect(loginBox!.y - (alertBox!.y + alertBox!.height)).toBeLessThan(80)
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused()
  // The eye button shows what was typed, and hides it again.
  const eye = page.getByRole('button', { name: 'Show password' })
  await eye.click()
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: 'Hide password' }).click()
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password')
})

test('the sign-up link keeps the theme, and sign-up words its refusals', async ({ page }) => {
  await openAccount(page, 'tidepool', 'sign-in')
  await page.getByRole('link', { name: 'Create one' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Create an account' })).toBeVisible()
  await page.getByLabel('Username').fill('ada')
  await page.getByLabel('Password', { exact: true }).fill('a long enough password')
  await page.getByRole('button', { name: 'Create my account' }).click()
  await expect(page.getByRole('alert')).toHaveText('That username is taken. Try another one.')
})

test('the name changes in place; a username change too soon says when', async ({ page }) => {
  await openAccount(page, 'nightcast', 'account-google')
  await page.getByRole('button', { name: 'Change your name' }).click()
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  await expect(name).toBeFocused()
  await name.fill('Maya C.')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Name saved.' })).toBeVisible()
  await page.getByRole('button', { name: 'Change your username' }).click()
  const username = page.getByRole('textbox', { name: 'Username', exact: true })
  await username.fill('Bad Name!')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(username).toHaveAttribute('aria-invalid', 'true')
  await username.fill('maya')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('alert')).toHaveText('You changed your username recently. You can change it again on Dec 31, 2026.')
})

test('a locked username has no Change button, and says when it can change', async ({ page }) => {
  await openAccount(page, 'nightcast', 'account')
  await expect(page.getByRole('button', { name: 'Change your username' })).toHaveCount(0)
  await expect(page.getByText('You can change it again on Dec 20, 2026.')).toBeVisible()
})

test('passkeys: add one, remove one, each named for screen readers', async ({ page }) => {
  await openAccount(page, 'tidepool', 'account-google')
  await expect(page.getByText('No passkey yet.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Add a passkey' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Passkey added.' })).toBeVisible()
  await page.getByRole('button', { name: 'Remove Passkey 1' }).click()
  await expect(page.getByRole('button', { name: 'Remove Passkey 1' })).toHaveCount(0)
  // Signed in too long ago
  await openAccount(page, 'tidepool', 'account&late')
  await page.getByRole('button', { name: 'Remove MacBook Air' }).click()
  await expect(page.getByRole('alert')).toContainText('sign out, sign in again, then remove the passkey within 5 minutes')
  await expect(page.getByRole('button', { name: 'Remove MacBook Air' })).toBeVisible()
})

test('a passkey refused because the sign-in is old: says to sign in again first', async ({ page }) => {
  await openAccount(page, 'tidepool', 'account&late')
  await page.getByRole('button', { name: 'Add a passkey' }).click()
  await expect(page.getByRole('alert')).toContainText('sign in again with your password or Google, then add the passkey')
})

for (const [view, google] of [
  ['sign-in', 'Continue with Google'],
  ['recovery', 'Connect Google'],
  ['account', 'Connect Google'],
  // Deleting asks a Google account to sign in again.
  ['account-google', 'Sign in with Google again'],
] as const)
  test(`back from Google (${view}): a page the browser kept has its buttons again`, async ({ page }) => {
    await openAccount(page, 'nightcast', `${view}&leaving`)
    const button = page.getByRole('button', { name: google })
    await button.click()
    await expect(button).toBeDisabled()
    // The action is done, and the panel stays busy: the page is being left.
    await page.waitForTimeout(600)
    await expect(button).toBeDisabled()
    // A page loaded anew says the same event, without "persisted".
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false })))
    await expect(button).toBeDisabled()
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
    await expect(button).toBeEnabled()
  })

test('deleting: a password account types it; a Google account signs in with Google again first', async ({ page }) => {
  await openAccount(page, 'nightcast', 'account')
  const danger = page.getByRole('region', { name: 'Delete account' })
  await danger.getByRole('button', { name: 'Delete my account' }).click()
  await expect(danger.getByRole('alert')).toHaveText('That password is wrong.')
  await danger.getByLabel('Type your password to confirm', { exact: true }).fill('nope')
  await danger.getByRole('button', { name: 'Delete my account' }).click()
  await expect(danger.getByRole('alert')).toHaveText('That password is wrong.')

  await openAccount(page, 'nightcast', 'account-google')
  const google = page.getByRole('region', { name: 'Delete account' })
  await expect(google.getByLabel('Type your password to confirm', { exact: true })).toHaveCount(0)
  await expect(google.getByRole('button', { name: 'Sign in with Google again' })).toBeVisible()
})

test('the Expo screen renders on react-native-web, in both modes', async ({ page }) => {
  await page.goto('/account-native?theme=nightcast&view=sign-in')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await page.getByRole('button', { name: 'No account yet? Create one' }).click()
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible()
  await page.goto('/account-native?theme=tidepool&view=profile')
  await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible()
  await expectFitsScreen(page)
})

test('the Expo screen asks "Is it yours?", and says why an answer is refused', async ({ page }) => {
  await page.goto('/account-native?theme=tidepool&view=address')
  await expect(page.getByRole('heading', { name: 'An account already uses this address. Is it yours?' })).toBeVisible()
  await page.getByRole('button', { name: 'Use its passkey' }).click()
  await expect(page.getByRole('alert')).toHaveText('That passkey opens another account. Use the one for this address.')
  await page.getByLabel('Password', { exact: true }).fill('not the password')
  await page.getByRole('button', { name: 'Connect Google' }).click()
  await expect(page.getByRole('alert')).toHaveText('That password is wrong.')
  await expectFitsScreen(page)
})

for (const lang of ['en', 'fr', 'es'] as const) {
  test(`"Is it yours?" fits a phone with a long address, in ${lang}`, async ({ page }) => {
    await openAccount(page, 'tidepool', `address&lang=${lang}&email=a.very.long.first.and.last.name.together@subdomain.example-company.com`)
    await expectFitsScreen(page)
    await openAccount(page, 'tidepool', `recovery&lang=${lang}`)
    await expectFitsScreen(page)
    await openAccount(page, 'tidepool', `account-removed&lang=${lang}`)
    await expectFitsScreen(page)
  })
}

test('"Is it yours?" words each refusal, and lets them try again', async ({ page }) => {
  await openAccount(page, 'nightcast', 'address')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('An account already uses this address. Is it yours?')
  await page.getByLabel('Password', { exact: true }).fill('nope')
  await page.getByRole('button', { name: 'Connect Google' }).click()
  await expect(page.getByRole('alert')).toHaveText('That password is wrong.')
  await page.getByRole('button', { name: 'Use its passkey' }).click()
  await expect(page.getByRole('alert')).toHaveText('That passkey opens another account. Use the one for this address.')
  await page.getByRole('button', { name: 'Go on with a new account' }).click()
  await expect(page.getByRole('alert')).toHaveText('That took too long. Continue with Google again.')
})

test('after sign-up: a way back in, or "Not now"', async ({ page }) => {
  await openAccount(page, 'nightcast', 'recovery')
  await page.getByRole('button', { name: 'Add a passkey' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
})

test('sign-up without an address has no field for one; a removed address is said once', async ({ page }) => {
  await openAccount(page, 'tidepool', 'sign-up-no-email')
  await expect(page.getByLabel('Email (optional)')).toHaveCount(0)
  await openAccount(page, 'tidepool', 'account-removed')
  await expect(page.getByText('From now on, sign in with your username: ada')).toBeVisible()
  await page.getByRole('button', { name: 'Got it' }).click()
  await expect(page.getByText('Your email address was removed')).toHaveCount(0)
})

test('a forgotten password: the passkey takes the old password’s place, once', async ({ page }) => {
  await openAccount(page, 'tidepool', 'account')
  const section = page.getByRole('region', { name: 'Change password' })
  await expect(section.getByLabel('Current password')).toBeVisible()
  await section.getByRole('button', { name: 'Use my passkey' }).click()
  await expect(section.getByText('You used your passkey less than 5 minutes ago')).toBeVisible()
  await expect(section.getByLabel('Current password')).toHaveCount(0)
  await section.getByLabel('New password').fill('a brand new password')
  await section.getByRole('button', { name: 'Change password' }).click()
  await expect(section.getByText('Check above that you know every passkey')).toBeVisible()
  await expect(section.getByLabel('Current password')).toBeVisible()
})

test('a passkey that can’t replace the password says why, and too late asks for it again', async ({ page }) => {
  await page.goto('/account?theme=nightcast&view=account-passkey&refuse=PASSKEY_TOO_NEW')
  const section = page.getByRole('region', { name: 'Change password' })
  await section.getByLabel('New password').fill('a brand new password')
  await section.getByRole('button', { name: 'Change password' }).click()
  await expect(section.getByRole('alert')).toContainText('less than 7 days ago')
  const danger = page.getByRole('region', { name: 'Delete account' })
  await danger.getByRole('button', { name: 'Delete my account' }).click()
  await danger.getByRole('button', { name: 'Yes, delete it' }).click()
  await expect(danger.getByRole('alert')).toHaveText('That was more than 5 minutes ago. Use your passkey again.')
})
