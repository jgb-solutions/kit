import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { contrastRatio } from '../admin/contrast'
import { AccountPage, type AccountPageProps } from './AccountPage'
import { SignInPanel, SignUpPanel } from './SignIn'
import { ACCOUNT_ERROR_TEXT } from './error-text'
import { PASSKEY_PASSWORD_TEXT } from './passkey-text'
import { accountTextEn, errorText } from './text'
import { AccountRoot, accountTheme } from './theme'

const ok = async () => ({ ok: true }) as const

test('every account form is sent by POST: before the page’s code is up, a GET would put the password in the address', async () => {
  for (const file of ['SignIn.tsx', 'Address.tsx', 'AccountPage.tsx']) {
    const forms = (await Bun.file(new URL(file, import.meta.url)).text()).match(/<form\b[^>]*/g) ?? []
    expect(forms.length, file).toBeGreaterThan(0)
    for (const form of forms) expect(form, file).toContain('method="post"')
  }
})

describe('kit/account text', () => {
  test('words a known code, and anything else as the fallback', () => {
    expect(errorText(accountTextEn, 'TOO_MANY_REQUESTS')).toBe(accountTextEn.errors.TOO_MANY_REQUESTS!)
    expect(errorText(accountTextEn, 'REAUTH_REQUIRED')).toContain('Google again')
    expect(errorText(accountTextEn, 'whatever')).toBe(accountTextEn.errors.fallback)
    expect(errorText(accountTextEn, undefined)).toBe(accountTextEn.errors.fallback)
    // Own keys only: a code can't reach Object.prototype.
    expect(errorText(accountTextEn, 'toString')).toBe(accountTextEn.errors.fallback)
    expect(errorText(accountTextEn, '__proto__')).toBe(accountTextEn.errors.fallback)
  })

  test('a limit that lasts says how long; a short one, or an app with its own words, stays as it was', () => {
    expect(errorText(accountTextEn, 'TOO_MANY_REQUESTS', 2378)).toBe('Too many tries. Try again in 40 minutes.')
    expect(errorText(accountTextEn, 'TOO_MANY_REQUESTS', 60)).toBe(accountTextEn.errors.TOO_MANY_REQUESTS!)
    const errors = { fallback: 'Réessayez.', TOO_MANY_REQUESTS: 'Trop d’essais.' }
    expect(errorText({ ...accountTextEn, errors }, 'TOO_MANY_REQUESTS', 2378)).toBe('Trop d’essais.')
    expect(errorText({ ...accountTextEn, errors, moreErrors: ACCOUNT_ERROR_TEXT.fr }, 'TOO_MANY_REQUESTS', 2378)).toContain('40 minutes')
  })

  test('new codes: the app’s words, then the kit’s in its language, and never English in another language', () => {
    const french = { ...accountTextEn, errors: { fallback: 'Réessayez.', USER_ALREADY_EXISTS: 'Adresse déjà utilisée.' } }
    for (const code of ['INVALID_EMAIL', 'SESSION_NOT_FRESH']) {
      expect(errorText(accountTextEn, code), code).not.toBe(accountTextEn.errors.fallback)
      expect(errorText(french, code), code).toBe('Réessayez.')
      expect(errorText({ ...french, errors: { ...french.errors, [code]: 'À nous' } }, code)).toBe('À nous')
    }
    expect(errorText(french, 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL')).toBe('Adresse déjà utilisée.')
    for (const lang of ['en', 'fr', 'es'] as const) {
      const text = { ...french, moreErrors: ACCOUNT_ERROR_TEXT[lang], passkeyPassword: PASSKEY_PASSWORD_TEXT[lang] }
      expect(errorText(text, 'INVALID_EMAIL')).toBe(ACCOUNT_ERROR_TEXT[lang].errors.INVALID_EMAIL)
      expect(errorText(text, 'SESSION_NOT_FRESH')).toBe(PASSKEY_PASSWORD_TEXT[lang].addAgain!)
      expect(errorText(text, 'SESSION_NOT_FRESH')).toContain('Google')
    }
  })

  test('dates print the same on the server and in the browser (UTC), and a bad one prints nothing', () => {
    expect(accountTextEn.date('2026-12-05T23:30:00Z')).toBe('Dec 5, 2026')
    expect(accountTextEn.date('not a date')).toBe('')
  })
})

describe('kit/account theme', () => {
  test('turns the theme into CSS variables, and picks a readable text colour for the brand', () => {
    expect(accountTheme({ brand: '#d42320', radiusButton: '999px' })).toEqual({
      '--jac-brand': '#d42320',
      '--jac-radius-button': '999px',
      '--jac-brand-ink': '#ffffff',
    } as never)
    expect(accountTheme({ brand: '#ffd84a' })).toMatchObject({ '--jac-brand-ink': '#17171c' })
    expect(accountTheme({ brand: '#ffd84a', brandInk: '#000' })).toMatchObject({ '--jac-brand-ink': '#000' })
  })

  test('drops a value that could break out of the declaration, and unknown keys', () => {
    expect(accountTheme({ brand: 'red; } body { display: none' })).toEqual({})
    expect(accountTheme({ ink: '</style>' })).toEqual({})
    for (const hostile of [
      'url(https://example.com/x)',
      'image-set("a.png" 1x)',
      'red !important',
      'red /* x */',
      'red\\;',
      'red\nblue',
      '@import x',
    ])
      expect(accountTheme({ brand: hostile }), hostile).toEqual({})
    expect(accountTheme({ fontBody: "'Figtree', system-ui, sans-serif", brand: 'oklch(56% 0.21 28)' })).toEqual({
      '--jac-font-body': "'Figtree', system-ui, sans-serif",
      '--jac-brand': 'oklch(56% 0.21 28)',
    } as never)
    expect(accountTheme({ nope: 'x' } as never)).toEqual({})
  })

  test("the kit's own colours meet WCAG AA, light and dark", () => {
    const LIGHT = {
      surface: '#ffffff',
      page: '#f4f4f6',
      ink: '#17171c',
      muted: '#5b5b66',
      bad: '#b42318',
      good: '#146c43',
      warn: '#845400',
      info: '#1d5c9e',
      brandText: '#2a4bb3',
    }
    const DARK = {
      surface: '#15151a',
      page: '#0b0b0e',
      ink: '#eeeef1',
      muted: '#aaaab2',
      bad: '#ff7a6b',
      good: '#4cc38a',
      warn: '#f0b429',
      info: '#7cc4fa',
      brandText: '#9db0f2',
    }
    for (const [name, t] of Object.entries({ LIGHT, DARK }))
      for (const surface of [t.surface, t.page])
        for (const color of [t.ink, t.muted, t.bad, t.good, t.warn, t.info, t.brandText])
          expect(contrastRatio(color, surface), `${name}: ${color} on ${surface}`).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio('#ffffff', '#2f54c8')).toBeGreaterThanOrEqual(4.5) // the default brand button
    expect(contrastRatio('#ffffff', '#b42318')).toBeGreaterThanOrEqual(4.5) // danger, light
    expect(contrastRatio('#ffffff', '#d42320')).toBeGreaterThanOrEqual(4.5) // danger, dark
    expect(contrastRatio('#1f1f1f', '#ffffff')).toBeGreaterThanOrEqual(4.5) // Google's button
  })

  test('AccountRoot sets the scheme only when fixed', () => {
    expect(renderToStaticMarkup(<AccountRoot>x</AccountRoot>)).toBe('<div class="jac-root">x</div>')
    expect(
      renderToStaticMarkup(
        <AccountRoot scheme="dark" fill>
          x
        </AccountRoot>,
      ),
    ).toContain('data-theme="dark" data-fill=""')
  })
})

/** The text of the page in reading order, one line per heading, field label or button (its aria-label when it has no text). */
function outline(html: string): string[] {
  return [...html.matchAll(/<(h1|h2|label|button)([^>]*)>([\s\S]*?)<\/\1>/g)].map(
    ([, tag, attrs, inner]) => `${tag}: ${inner!.replace(/<[^>]+>/g, '').trim() || (attrs!.match(/aria-label="([^"]*)"/)?.[1] ?? '')}`,
  )
}

describe('kit/account panels keep the fixed order', () => {
  test('sign in: reason, Google, passkey, or, login, password, submit', () => {
    const html = renderToStaticMarkup(
      <SignInPanel text={accountTextEn} reason="Sign in to save it." google={ok} passkey={ok} onSignIn={ok} signUpHref="/sign-up" />,
    )
    expect(outline(html)).toEqual([
      'h1: Sign in',
      'button: Continue with Google',
      'button: Sign in with a passkey',
      'label: Username or email',
      'label: Password',
      'button: Show password',
      'button: Sign in',
    ])
    expect(html).toContain('role="status"') // the reason: calm, not an alert
    expect(html).toContain('autoComplete="username webauthn"')
    expect(html.indexOf('Sign in to save it.')).toBeLessThan(html.indexOf('Continue with Google'))
    expect(html).toContain('href="/sign-up"')
  })

  test('sign in without Google or passkeys has no "or"', () => {
    const html = renderToStaticMarkup(<SignInPanel text={accountTextEn} onSignIn={ok} signUpHref="/sign-up" />)
    expect(html).not.toContain('jac-or')
  })

  test('sign up: Google, or, username, email, password, the no-email warning, submit', () => {
    const html = renderToStaticMarkup(<SignUpPanel text={accountTextEn} google={ok} onSignUp={ok} signInHref="/sign-in" />)
    expect(outline(html)).toEqual([
      'h1: Create an account',
      'button: Continue with Google',
      'label: Username',
      'label: Email (optional)',
      'label: Password',
      'button: Show password',
      'button: Create my account',
    ])
    expect(html).toContain('autoComplete="new-password"')
    expect(html).toContain('minLength="12"')
    expect(html.indexOf(accountTextEn.signUp.recovery.slice(0, 20))).toBeLessThan(html.indexOf('Create my account</button>'))
  })

  test('an error from the URL shows at once, as an alert', () => {
    const html = renderToStaticMarkup(
      <SignInPanel text={accountTextEn} initialError="ACCOUNT_NOT_LINKED" onSignIn={ok} signUpHref="/sign-up" />,
    )
    expect(html).toContain('role="alert"')
    expect(html).toContain('connect Google from your account page')
  })

  const page: AccountPageProps = {
    text: accountTextEn,
    user: { name: 'Ada Lovelace', username: 'ada', email: 'ada@example.com' },
    onSignOut: () => {},
    profile: { onSaveName: ok, onSaveUsername: ok, adminHref: '/admin' },
    passkeys: { passkeys: [{ id: 'p1', name: null, createdAt: '2026-12-01T10:00:00Z' }], onAdd: ok, onRemove: ok },
    google: { connected: false, onConnect: ok },
    password: { hasPassword: true, onChange: ok, onSet: ok },
    danger: { confirm: { mode: 'password' }, onDelete: ok },
    afterProfile: <section className="app-card">Notifications</section>,
  }

  test('account page: header, Profile, the app’s cards, Passkeys, Google, Password, Delete', () => {
    const html = renderToStaticMarkup(<AccountPage {...page} />)
    expect(outline(html).filter((line) => line.startsWith('h'))).toEqual([
      'h1: Your account',
      'h2: Profile',
      'h2: Passkeys',
      'h2: Google',
      'h2: Change password',
      'h2: Delete account',
    ])
    expect(html.indexOf('app-card')).toBeGreaterThan(html.indexOf('Profile'))
    expect(html.indexOf('app-card')).toBeLessThan(html.indexOf('Passkeys'))
    expect(html).toContain('aria-label="Remove Passkey 1"')
    expect(html).toContain('Added Dec 1, 2026')
    expect(html).toContain('href="/admin"')
  })

  test('an account made with Google: Set a password, and deletion through a fresh Google sign-in', () => {
    const html = renderToStaticMarkup(
      <AccountPage
        {...page}
        password={{ hasPassword: false, onChange: ok, onSet: ok }}
        danger={{ confirm: { mode: 'reauth', fresh: false, onReauth: ok }, onDelete: ok }}
      />,
    )
    expect(html).toContain('h2 id')
    expect(html).toContain('Set a password')
    expect(html).toContain(accountTextEn.page.passkeysIntroGoogle)
    expect(html).toContain('Sign in with Google again')
    expect(html).not.toContain('Type your password to confirm')
    const fresh = renderToStaticMarkup(
      <AccountPage {...page} danger={{ confirm: { mode: 'reauth', fresh: true, onReauth: ok }, onDelete: ok }} />,
    )
    expect(fresh).toContain('Delete my account')
    expect(fresh).not.toContain('Sign in with Google again')
  })

  test('the welcome note shows only until the first passkey', () => {
    expect(renderToStaticMarkup(<AccountPage {...page} welcome />)).not.toContain(accountTextEn.page.welcome.slice(0, 20))
    expect(renderToStaticMarkup(<AccountPage {...page} welcome passkeys={{ ...page.passkeys, passkeys: [] }} />)).toContain(
      accountTextEn.page.welcome.slice(0, 20),
    )
  })
})

describe('kit/account design review (2026-12-05)', () => {
  const css = async (name: string) => Bun.file(new URL(`./styles/${name}`, import.meta.url)).text()
  const rule = (sheet: string, selector: string) => {
    const start = sheet.indexOf(`${selector} {`)
    return start < 0 ? '' : sheet.slice(start, sheet.indexOf('}', start))
  }

  test('danger never looks like the brand: an outline in the error colour, and a different default colour', async () => {
    const ui = await css('10-ui.css')
    const danger = rule(ui, ".jac-button[data-variant='danger']")
    expect(danger).toContain('background: transparent')
    expect(danger).toContain('border-color: var(--jac-bad)')
    expect(danger).not.toContain('--jac-brand')
    const tokens = await css('00-tokens.css')
    const value = (name: string) => tokens.match(new RegExp(`${name}: (#[0-9a-f]+);`))?.[1]
    expect(value('--jac-brand')).toBeDefined()
    expect(value('--jac-brand')).not.toBe(value('--jac-bad-fill'))
  })

  test('every button, Google included, takes its corners from one token', async () => {
    const ui = await css('10-ui.css')
    for (const selector of ['.jac-button', '.jac-google'])
      expect(rule(ui, selector), selector).toContain('border-radius: var(--jac-radius-button)')
  })

  test('sign in links to sign-up once, and a forgotten password has a way out', () => {
    const html = renderToStaticMarkup(<SignInPanel text={accountTextEn} reason="Sign in to save it." onSignIn={ok} signUpHref="/sign-up" />)
    expect(html.split('href="/sign-up"').length - 1).toBe(1)
    expect(accountTextEn.signIn.forgot).toContain('team')
    expect(JSON.stringify(accountTextEn)).not.toContain('only way back in')
  })

  test('every password field has a show button; other fields do not', () => {
    const signIn = renderToStaticMarkup(<SignInPanel text={accountTextEn} onSignIn={ok} signUpHref="/sign-up" />)
    expect(signIn.match(/aria-label="Show password"/g)).toHaveLength(1)
    expect(signIn).toContain('aria-pressed="false"')
    const signUp = renderToStaticMarkup(<SignUpPanel text={accountTextEn} onSignUp={ok} signInHref="/sign-in" />)
    expect(signUp.match(/aria-label="Show password"/g)).toHaveLength(1)
    // A translation without the new words still gets English ones.
    const { showPassword: _, ...fields } = accountTextEn.fields
    const old = renderToStaticMarkup(<SignInPanel text={{ ...accountTextEn, fields }} onSignIn={ok} signUpHref="/sign-up" />)
    expect(old).toContain('aria-label="Show password"')
  })
})
