import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AccountPage,
  AccountRoot,
  ACCOUNT_ERROR_TEXT,
  accountTextEn,
  ADDRESS_TEXT,
  PASSKEY_PASSWORD_TEXT,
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
 * `?theme=nightcast|tidepool`, `?view=sign-in|sign-up|sign-up-no-email|address|recovery|account|account-google|account-removed|account-passkey`, `?lang=en|fr|es`
 * for the address and passkey words.
 */
const params = new URLSearchParams(location.search)
const look = THEMES[themeOf(params.get('theme'))]
const view = params.get('view') ?? 'sign-in'
const lang = params.get('lang')
const words = lang === 'fr' || lang === 'es' ? lang : 'en'
const text = {
  ...accountTextEn,
  address: ADDRESS_TEXT[words],
  passkeyPassword: PASSKEY_PASSWORD_TEXT[words],
  moreErrors: ACCOUNT_ERROR_TEXT[words],
}

const wait = (ms = 400) => new Promise<void>((resolve) => setTimeout(resolve, ms))
/** The demo answers like authServer: a wrong password is refused, anything else goes through. */
const answer = async (code?: string): Promise<AccountResult> => (await wait(), code ? { ok: false, code } : { ok: true })
/** `?leaving`: going to Google works, so the page is being left. */
const toGoogle = (code: string) => () => answer(params.has('leaving') ? undefined : code)

function Account({ google, removed = false, usedPasskey = false }: { google: boolean; removed?: boolean; usedPasskey?: boolean }) {
  const [recent, setRecent] = useState(usedPasskey)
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
        onAdd: async (name) =>
          params.has('late')
            ? answer('SESSION_NOT_FRESH')
            : (await wait(),
              setPasskeys((list) => [{ id: crypto.randomUUID(), name, createdAt: new Date().toISOString() }, ...list]),
              { ok: true }),
        onRemove: async (id) =>
          params.has('late')
            ? answer('REAUTH_REQUIRED')
            : (await wait(), setPasskeys((list) => list.filter((p) => p.id !== id)), { ok: true }),
      }}
      google={{ connected: google, onConnect: toGoogle('GOOGLE_ALREADY_LINKED') }}
      password={{
        hasPassword: !google,
        onChange: ({ currentPassword }) => answer(currentPassword === 'right password' ? undefined : 'INVALID_PASSWORD'),
        onSet: () => answer(),
        passkey: google
          ? undefined
          : {
              recent,
              onUse: async () => (await wait(), setRecent(true), { ok: true }),
              onNew: async () => answer(params.get('refuse') ?? undefined),
            },
      }}
      danger={{
        confirm: google || recent ? { mode: 'reauth', fresh: recent, onReauth: () => answer() } : { mode: 'password' },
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
            google={toGoogle('google')}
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
        ) : view === 'account-passkey' ? (
          <Account google={false} usedPasskey />
        ) : view === 'account' || view === 'account-google' ? (
          <Account google={view === 'account-google'} />
        ) : (
          <SignInPanel
            text={text}
            reason="Sign in to save Morning Jazz to your favorites."
            google={toGoogle('google')}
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
