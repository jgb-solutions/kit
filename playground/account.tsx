import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AccountPage,
  AccountRoot,
  accountTextEn,
  ADDRESS_TEXT,
  AddressInUsePanel,
  RecoveryPanel,
  SignInPanel,
  SignUpPanel,
  type AccountResult,
  type Passkey,
} from '../src/account'
import { THEMES, themeOf } from './account-themes'

/**
 * kit/account's pages on made-up data, for development, the E2E tests and the review screenshots.
 * `?theme=nightcast|tidepool`, `?view=sign-in|sign-up|sign-up-no-email|address|recovery|account|account-google|account-removed`, `?lang=en|fr|es`
 * for the address words.
 */
const params = new URLSearchParams(location.search)
const look = THEMES[themeOf(params.get('theme'))]
const view = params.get('view') ?? 'sign-in'
const lang = params.get('lang')
const text = { ...accountTextEn, address: ADDRESS_TEXT[lang === 'fr' || lang === 'es' ? lang : 'en'] }

const wait = (ms = 400) => new Promise<void>((resolve) => setTimeout(resolve, ms))
/** The demo answers like authServer: a wrong password is refused, anything else goes through. */
const answer = async (code?: string): Promise<AccountResult> => (await wait(), code ? { ok: false, code } : { ok: true })

function Account({ google, removed = false }: { google: boolean; removed?: boolean }) {
  const [told, setTold] = useState(false)
  const [passkeys, setPasskeys] = useState<Passkey[]>(
    google
      ? []
      : [
          { id: 'p1', name: 'MacBook Air', createdAt: '2026-11-28T09:12:00Z' },
          { id: 'p2', name: null, createdAt: '2026-12-02T18:40:00Z' },
        ],
  )
  return (
    <AccountPage
      text={text}
      welcome={google}
      addressRemoved={removed && !told ? () => setTold(true) : undefined}
      user={
        google
          ? { name: 'Maya Chen', username: 'maya.chen', email: 'maya@example.com', emailConfirmed: false }
          : { name: 'Ada Lovelace', username: 'ada', email: null }
      }
      onSignOut={() => wait()}
      profile={{
        onSaveName: () => answer(),
        onSaveUsername: async () => (await wait(), { ok: false, code: 'USERNAME_CHANGED_RECENTLY', until: '2026-12-31T00:00:00Z' }),
        usernameLockedUntil: google ? null : '2026-12-20T00:00:00Z',
        adminHref: google ? undefined : '#admin',
      }}
      afterProfile={
        <section className="jac-section" aria-label="Notifications">
          <h2 className="jac-h2">Notifications</h2>
          <p className="jac-text">The app’s own card goes here (notifications, a callout).</p>
        </section>
      }
      passkeys={{
        passkeys,
        onAdd: async (name) => (
          await wait(),
          setPasskeys((list) => [{ id: crypto.randomUUID(), name, createdAt: new Date().toISOString() }, ...list]),
          { ok: true }
        ),
        onRemove: async (id) => (await wait(), setPasskeys((list) => list.filter((p) => p.id !== id)), { ok: true }),
      }}
      google={{ connected: google, onConnect: () => answer('GOOGLE_ALREADY_LINKED') }}
      password={{
        hasPassword: !google,
        onChange: ({ currentPassword }) => answer(currentPassword === 'right password' ? undefined : 'INVALID_PASSWORD'),
        onSet: () => answer(),
      }}
      danger={{
        confirm: google ? { mode: 'reauth', fresh: false, onReauth: () => answer() } : { mode: 'password' },
        onDelete: () => answer('INVALID_PASSWORD'),
      }}
    />
  )
}

function Playground() {
  const signUpHref = `?theme=${params.get('theme') ?? 'nightcast'}&view=sign-up`
  const signInHref = `?theme=${params.get('theme') ?? 'nightcast'}&view=sign-in`
  return (
    <AccountRoot theme={look.theme} scheme={look.scheme} fill>
      <header className="demo-bar">
        <span aria-hidden="true" />
        {look.name}
      </header>
      <main className="demo-main">
        {view === 'address' ? (
          <AddressInUsePanel
            text={text}
            email={params.get('email') ?? 'ana@example.com'}
            onConnect={({ password }) => answer(password === 'right password' ? undefined : 'INVALID_PASSWORD')}
            passkey={() => answer('ADDRESS_OTHER_ACCOUNT')}
            onNew={() => answer('ADDRESS_QUESTION_EXPIRED')}
          />
        ) : view === 'recovery' ? (
          <RecoveryPanel
            text={text}
            google={() => answer('google')}
            passkey={() => answer('passkeyCancelled')}
            onSkip={() => location.assign(signInHref)}
          />
        ) : view === 'account-removed' ? (
          <Account google={false} removed />
        ) : view === 'sign-up' || view === 'sign-up-no-email' ? (
          <SignUpPanel
            text={text}
            email={view === 'sign-up' ? 'optional' : 'none'}
            google={() => answer('signup_disabled')}
            onSignUp={() => answer('USERNAME_IS_ALREADY_TAKEN')}
            signInHref={signInHref}
          />
        ) : view === 'account' || view === 'account-google' ? (
          <Account google={view === 'account-google'} />
        ) : (
          <SignInPanel
            text={text}
            reason="Sign in to save Morning Jazz to your favorites."
            google={() => answer('google')}
            passkey={() => answer('passkeyCancelled')}
            onSignIn={() => answer('INVALID_EMAIL_OR_PASSWORD')}
            signUpHref={signUpHref}
          />
        )}
      </main>
    </AccountRoot>
  )
}

createRoot(document.getElementById('root')!).render(<Playground />)
