import { useState, type FormEvent } from 'react'
import { ADDRESS_TEXT } from '../auth/address-text'
import { PASSWORD } from '../auth/rules'
import { useBusy } from './busy'
import { errorText, type AccountText } from './text'
import { AccountButton, AuthCard, AuthField, FormMessage, GoogleButton, KeyIcon, attempt, passwordWords, type AccountResult } from './ui'

/** One action at a time; a success keeps the panel busy, as the app is taking the person somewhere else. */
function useAnswer(text: AccountText) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useBusy()
  async function run(action: () => Promise<AccountResult>) {
    setBusy(true)
    setError(null)
    const result = await attempt(action)
    if (result.ok) return
    const { address = ADDRESS_TEXT.en } = text
    const own = Object.hasOwn(address.errors, result.code) ? address.errors[result.code as keyof typeof address.errors] : undefined
    setError(own ?? errorText(text, result.code, result.retryAfter))
    setBusy(false)
  }
  return { error, busy, run }
}

export type AddressInUsePanelProps = {
  text: AccountText
  /** The address Google confirmed (kit/auth/server's `googleAddress`). */
  email: string
  /** "Yes", with the account's password: `connectGoogleAddress({ password })`, then go to its `redirect`. */
  onConnect: (input: { password: string }) => Promise<AccountResult>
  /** "Yes", with its passkey: sign in with it, then `connectGoogleAddress({})`. Leave out where passkeys can't work. */
  passkey?: (() => Promise<AccountResult>) | undefined
  /** "No": `newGoogleAddressAccount()`. Leave out when new accounts are closed (`canCreate`). */
  onNew?: (() => Promise<AccountResult>) | undefined
}

/** "An account already uses this address. Is it yours?": yes, with its password or passkey, or no. */
export function AddressInUsePanel({ text, email, onConnect, passkey, onNew }: AddressInUsePanelProps) {
  const t = (text.address ?? ADDRESS_TEXT.en).question
  const { error, busy, run } = useAnswer(text)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = String(new FormData(event.currentTarget).get('password') ?? '')
    void run(() => onConnect({ password }))
  }
  return (
    <AuthCard title={t.title} intro={email}>
      <h2 className="jac-h2">{t.yes}</h2>
      <p className="jac-text">{t.yesBody}</p>
      <form method="post" onSubmit={submit} noValidate>
        {error && <FormMessage kind="error">{error}</FormMessage>}
        <AuthField
          label={text.fields.password}
          name="password"
          type="password"
          autoComplete="current-password"
          maxLength={PASSWORD.max}
          password={passwordWords(text.fields)}
          required
        />
        <div className="jac-stack-sm">
          <AccountButton type="submit" block disabled={busy}>
            {t.submit}
          </AccountButton>
          {passkey && (
            <AccountButton variant="quiet" block icon={<KeyIcon />} disabled={busy} onClick={() => void run(passkey)}>
              {t.passkey}
            </AccountButton>
          )}
        </div>
      </form>
      {onNew && (
        <section className="jac-choice">
          <h2 className="jac-h2">{t.no}</h2>
          <p className="jac-text">{t.noBody}</p>
          <AccountButton variant="quiet" block disabled={busy} onClick={() => void run(onNew)}>
            {t.create}
          </AccountButton>
        </section>
      )}
    </AuthCard>
  )
}

export type RecoveryPanelProps = {
  text: AccountText
  /** Connects Google. Leave out when Google isn't set up. */
  google?: (() => Promise<AccountResult>) | undefined
  passkey?: (() => Promise<AccountResult>) | undefined
  onSkip: () => void
}

/** Right after sign-up, for an account with no address, no Google and no passkey: a way back in, or "Not now". */
export function RecoveryPanel({ text, google, passkey, onSkip }: RecoveryPanelProps) {
  const t = (text.address ?? ADDRESS_TEXT.en).recovery
  const { error, busy, run } = useAnswer(text)
  return (
    <AuthCard title={t.title} intro={t.body}>
      {error && <FormMessage kind="error">{error}</FormMessage>}
      <div className="jac-stack-sm">
        {google && <GoogleButton label={t.google} disabled={busy} onClick={() => void run(google)} />}
        {passkey && (
          <AccountButton variant="quiet" block icon={<KeyIcon />} disabled={busy} onClick={() => void run(passkey)}>
            {t.passkey}
          </AccountButton>
        )}
        {/* Never held back by a Google or passkey step that is still open. */}
        <button type="button" className="jac-link jac-skip" onClick={onSkip}>
          {t.skip}
        </button>
      </div>
    </AuthCard>
  )
}

/** Once, on the account page: "Your email address was removed from this account" (`addressNotice`, `addressNoticeSeen`). */
export function AddressRemovedNotice({ text, username, onSeen }: { text: AccountText; username: string; onSeen: () => void }) {
  const t = (text.address ?? ADDRESS_TEXT.en).notice
  return (
    <section className="jac-section" aria-labelledby="jac-address-removed">
      <h2 className="jac-h2" id="jac-address-removed">
        {t.title}
      </h2>
      <p className="jac-text">{t.body}</p>
      <p className="jac-text">
        <strong>{t.username(username)}</strong>
      </p>
      <p className="jac-text">
        <strong>{t.wasYou}</strong> {t.wasYouBody}
      </p>
      <AccountButton variant="quiet" onClick={onSeen}>
        {t.ok}
      </AccountButton>
    </section>
  )
}
