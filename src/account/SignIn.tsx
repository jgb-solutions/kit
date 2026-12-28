import { useEffect, useRef, useState, type FormEvent } from 'react'
import { PASSWORD, USERNAME } from '../auth/rules'
import { useBusy } from './busy'
import { errorText, type AccountText } from './text'
import {
  AccountButton,
  AuthCard,
  AuthField,
  FormMessage,
  GoogleButton,
  KeyIcon,
  Notice,
  OrDivider,
  attempt,
  passwordWords,
  plainAccountLink,
  type AccountLink,
  type AccountResult,
} from './ui'

type Action<Input = void> = (input: Input) => Promise<AccountResult>

type Shared = {
  text: AccountText
  /** Why the visitor was sent here, in the app's words ("Sign in to save it to your favorites"). */
  reason?: string | undefined
  /** An error code to show at once, such as Google's `?error=` after a failed sign-in. */
  initialError?: string | undefined
  /** Starts Google's sign-in (usually a redirect). Leave out when Google isn't set up. */
  google?: Action | undefined
  renderLink?: AccountLink | undefined
}

/**
 * The state of a panel: one action at a time, its error worded by the app's text. A successful action
 * keeps the panel busy: the app is taking the person somewhere else, until they come back.
 */
function usePanel(text: AccountText, initialError: string | undefined) {
  const [error, setError] = useState<string | null>(initialError ? errorText(text, initialError) : null)
  const [busy, setBusy] = useBusy()
  // Bumped on every failure, so a form can move the focus back even when the words are the same.
  const [failures, setFailures] = useState(0)
  async function run(action: () => Promise<AccountResult>) {
    setBusy(true)
    setError(null)
    const result = await attempt(action)
    if (result.ok) return
    setError(errorText(text, result.code, result.retryAfter))
    setFailures((n) => n + 1)
    setBusy(false)
  }
  return { error, busy, run, failures }
}

export type SignInPanelProps = Shared & {
  signUpHref: string
  onSignIn: Action<{ login: string; password: string }>
  /** Signs in with a passkey. Leave out where passkeys can't work. */
  passkey?: Action | undefined
}

/**
 * Sign in: the reason, an error, Google, a passkey, "or", then username or email and
 * password. The footer links to sign-up.
 */
export function SignInPanel({
  text,
  reason,
  initialError,
  google,
  passkey,
  onSignIn,
  signUpHref,
  renderLink = plainAccountLink,
}: SignInPanelProps) {
  const { error, busy, run, failures } = usePanel(text, initialError)
  const t = text.signIn
  // After a wrong password, the focus stays in the password field, ready for another try.
  const passwordRef = useRef<HTMLInputElement>(null)
  // Where the last try came from: the form's errors show above its fields, the others' at the top.
  const [fromForm, setFromForm] = useState(false)
  useEffect(() => {
    if (failures > 0 && fromForm) passwordRef.current?.focus()
  }, [failures, fromForm])
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setFromForm(true)
    void run(() => onSignIn({ login: String(form.get('login') ?? '').trim(), password: String(form.get('password') ?? '') }))
  }
  return (
    <AuthCard
      title={t.title}
      footer={
        <>
          {t.noAccount} {renderLink({ href: signUpHref, className: 'jac-link', children: t.createOne })}
        </>
      }
    >
      {reason && <Notice>{reason}</Notice>}
      {/* Google's and the passkey's errors show here; the form's show right above its fields. */}
      {error && !fromForm && <FormMessage kind="error">{error}</FormMessage>}
      <div className="jac-stack-sm">
        {google && (
          <GoogleButton
            label={t.google}
            disabled={busy}
            onClick={() => {
              setFromForm(false)
              void run(google)
            }}
          />
        )}
        {passkey && (
          <AccountButton
            variant="quiet"
            block
            icon={<KeyIcon />}
            disabled={busy}
            onClick={() => {
              setFromForm(false)
              void run(passkey)
            }}
          >
            {t.passkey}
          </AccountButton>
        )}
      </div>
      {(google || passkey) && <OrDivider label={t.or} />}
      <form method="post" onSubmit={submit} noValidate>
        {error && fromForm && <FormMessage kind="error">{error}</FormMessage>}
        <AuthField
          label={text.fields.login}
          name="login"
          autoComplete="username webauthn"
          autoCapitalize="none"
          spellCheck={false}
          required
        />
        <AuthField
          label={text.fields.password}
          name="password"
          type="password"
          autoComplete="current-password"
          maxLength={PASSWORD.max}
          password={passwordWords(text.fields)}
          inputRef={passwordRef}
          required
        />
        <AccountButton type="submit" block disabled={busy}>
          {t.submit}
        </AccountButton>
      </form>
      <p className="jac-note">{t.forgot}</p>
    </AuthCard>
  )
}

export type SignUpRules = { usernameMin: number; usernameMax: number; passwordMin: number; passwordMax: number }
/** kit/auth/rules' limits, the ones authServer checks. */
export const DEFAULT_SIGN_UP_RULES: SignUpRules = {
  usernameMin: USERNAME.min,
  usernameMax: USERNAME.max,
  passwordMin: PASSWORD.min,
  passwordMax: PASSWORD.max,
}

export type SignUpPanelProps = Shared & {
  signInHref: string
  onSignUp: Action<{ username: string; email: string; password: string }>
  rules?: SignUpRules | undefined
  /** `'none'` in an app that sends no email (standardAuthOptions' `signUpEmail`): no address field. */
  email?: 'none' | 'optional' | undefined
}

/**
 * Create an account: the reason, an error, Google and "or", then username, email
 * (optional, or not asked) and password, the no-email warning, and the button. The footer links to sign-in.
 */
export function SignUpPanel({
  text,
  reason,
  initialError,
  google,
  onSignUp,
  signInHref,
  rules = DEFAULT_SIGN_UP_RULES,
  email = 'optional',
  renderLink = plainAccountLink,
}: SignUpPanelProps) {
  const { error, busy, run } = usePanel(text, initialError)
  const t = text.signUp
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void run(() =>
      onSignUp({
        username: String(form.get('username') ?? '')
          .trim()
          .toLowerCase(),
        email: String(form.get('email') ?? '').trim(),
        password: String(form.get('password') ?? ''),
      }),
    )
  }
  return (
    <AuthCard
      title={t.title}
      intro={t.intro}
      footer={
        <>
          {t.haveAccount} {renderLink({ href: signInHref, className: 'jac-link', children: t.signIn })}
        </>
      }
    >
      {reason && <Notice>{reason}</Notice>}
      {error && <FormMessage kind="error">{error}</FormMessage>}
      {google && (
        <>
          <GoogleButton label={text.signIn.google} disabled={busy} onClick={() => void run(google)} />
          <OrDivider label={text.signIn.or} />
        </>
      )}
      <form method="post" onSubmit={submit} noValidate>
        <AuthField
          label={text.fields.username}
          hint={text.fields.usernameHint(rules.usernameMin, rules.usernameMax)}
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          minLength={rules.usernameMin}
          maxLength={rules.usernameMax}
          pattern="[A-Za-z0-9_.]+"
          required
        />
        {email === 'optional' && (
          <AuthField label={text.fields.email} hint={text.fields.emailHint} name="email" type="email" autoComplete="email" />
        )}
        <AuthField
          label={text.fields.password}
          hint={text.fields.passwordHint(rules.passwordMin)}
          name="password"
          type="password"
          password={passwordWords(text.fields)}
          autoComplete="new-password"
          minLength={rules.passwordMin}
          maxLength={rules.passwordMax}
          required
        />
        <FormMessage kind="warning">{t.recovery}</FormMessage>
        <AccountButton type="submit" block disabled={busy}>
          {t.submit}
        </AccountButton>
      </form>
    </AuthCard>
  )
}

/** After Google sends the person back: "Signed in. Taking you back…" while the app finishes. */
export function SignedInPanel({ text }: { text: AccountText }) {
  return (
    <AuthCard title={text.signedIn.title}>
      <p role="status" className="jac-text">
        {text.signedIn.body}
      </p>
    </AuthCard>
  )
}
