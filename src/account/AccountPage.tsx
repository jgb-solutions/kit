import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ADDRESS_TEXT } from '../auth/address-text'
import { PASSKEY_PASSWORD_TEXT } from './passkey-text'
import { displayNameProblem, PASSWORD, USERNAME, usernameErrorCode } from '../auth/rules'
import { AddressRemovedNotice } from './Address'
import { useBusy } from './busy'
import { errorText, type AccountText } from './text'
import {
  AccountAvatar,
  AccountButton,
  AuthField,
  FormMessage,
  GoogleButton,
  KeyIcon,
  SignOutIcon,
  TrashIcon,
  attempt,
  passwordWords,
  plainAccountLink,
  type AccountLink,
  type AccountResult,
  type MessageKind,
} from './ui'

type Message = { kind: MessageKind; text: string } | null

/** A card of the account page, named by its h2. */
export function AccountSection({
  title,
  tone,
  children,
  sectionRef,
}: {
  title: string
  tone?: 'danger'
  children: ReactNode
  sectionRef?: React.Ref<HTMLElement>
}) {
  const id = useId()
  return (
    <section ref={sectionRef} aria-labelledby={id} className="jac-section" data-tone={tone}>
      <h2 id={id} className="jac-h2">
        {title}
      </h2>
      {children}
    </section>
  )
}

/** The page title and Sign out. */
export function AccountHeader({ text, onSignOut }: { text: AccountText; onSignOut: () => void | Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="jac-page-head">
      <h1 className="jac-page-title">{text.page.title}</h1>
      <AccountButton
        variant="quiet"
        icon={<SignOutIcon />}
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          try {
            await onSignOut()
          } finally {
            setBusy(false)
          }
        }}
      >
        {text.page.signOut}
      </AccountButton>
    </div>
  )
}

export type AccountUser = {
  name: string
  username: string
  email: string | null
  /** false shows "Not confirmed" beside the address. */
  emailConfirmed?: boolean | undefined
  image?: string | null | undefined
}
/** A username change refused because the last one was recent: `until` is when the next can happen (ISO). */
export type SaveResult = AccountResult | { ok: false; code: 'USERNAME_CHANGED_RECENTLY'; until?: string | undefined }

type ProfileRowProps = {
  text: AccountText
  field: 'name' | 'username'
  value: string
  onSave: (value: string) => Promise<SaveResult>
  /** While a username can't change yet (ISO date): no Change button, a line saying when instead. */
  lockedUntil?: string | null | undefined
  usernameChangeDays: number
  nameMax: number
}

/** One profile row: label, value, Change; the change happens in place. */
function ProfileRow({ text, field, value, onSave, lockedUntil, usernameChangeDays, nameMax }: ProfileRowProps) {
  const t = text.page
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const label = field === 'username' ? t.username : t.displayName
  const editLabel = field === 'username' ? t.editUsername : t.editName

  async function save(typed: string) {
    const next = field === 'username' ? typed.trim().toLowerCase() : typed.trim()
    const problem =
      field === 'username'
        ? usernameErrorCode(next)
        : ({ empty: 'NAME_EMPTY', 'too-long': 'NAME_TOO_LONG', characters: 'NAME_CHARACTERS', none: null } as const)[
            displayNameProblem(next, nameMax) ?? 'none'
          ]
    if (problem) return setError(errorText(text, problem))
    if (next === value) return setEditing(false)
    setBusy(true)
    setError(null)
    const result: SaveResult | { ok: false; code: string } = await attempt(() => onSave(next))
    setBusy(false)
    if (result.ok) {
      setEditing(false)
      setNotice(field === 'username' ? t.usernameSaved(next) : t.nameSaved)
    } else if (result.code === 'USERNAME_CHANGED_RECENTLY' && 'until' in result && result.until) {
      setError(t.usernameWait(text.date(result.until)))
    } else setError(errorText(text, result.code))
  }

  if (editing)
    return (
      <form
        method="post"
        noValidate
        className="jac-row"
        aria-label={editLabel}
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault()
          void save(String(new FormData(event.currentTarget).get(field) ?? ''))
        }}
      >
        <AuthField
          label={label}
          hint={field === 'username' ? t.usernameRule(usernameChangeDays) : t.displayNameHint}
          error={error}
          name={field}
          defaultValue={value}
          // The person just pressed Change: the field they asked for takes the focus.
          autoFocus
          required
          {...(field === 'username'
            ? { autoComplete: 'username', autoCapitalize: 'none', spellCheck: false, minLength: USERNAME.min, maxLength: USERNAME.max }
            : { autoComplete: 'name', maxLength: nameMax })}
        />
        <div className="jac-actions">
          <AccountButton type="submit" disabled={busy}>
            {t.save}
          </AccountButton>
          <AccountButton
            variant="quiet"
            disabled={busy}
            onClick={() => {
              setEditing(false)
              setError(null)
            }}
          >
            {t.cancel}
          </AccountButton>
        </div>
      </form>
    )

  return (
    <div className="jac-row">
      {notice && <FormMessage kind="success">{notice}</FormMessage>}
      <div className="jac-row-line">
        <span className="jac-row-label">{label}</span>
        <span className="jac-row-value" data-strong={field === 'username' ? '' : undefined}>
          {field === 'username' ? `@${value}` : value}
        </span>
        {!lockedUntil && (
          <button
            type="button"
            className="jac-row-edit"
            aria-label={editLabel}
            onClick={() => {
              setEditing(true)
              setError(null)
              setNotice(null)
            }}
          >
            {t.edit}
          </button>
        )}
      </div>
      {lockedUntil && <p className="jac-row-note">{t.usernameNextChange(text.date(lockedUntil))}</p>}
    </div>
  )
}

export type ProfileSectionProps = {
  text: AccountText
  user: AccountUser
  onSaveName: (name: string) => Promise<SaveResult>
  onSaveUsername: (username: string) => Promise<SaveResult>
  usernameLockedUntil?: string | null | undefined
  /** How often a username may change (the app's rule; 30 is common). */
  usernameChangeDays?: number | undefined
  nameMax?: number | undefined
  /** A link to the admin panel, for people allowed in. */
  adminHref?: string | undefined
  renderLink?: AccountLink | undefined
}

/** Profile: the person, then name, username and email rows, and the admin link. */
export function ProfileSection({
  text,
  user,
  onSaveName,
  onSaveUsername,
  usernameLockedUntil,
  usernameChangeDays = 30,
  nameMax = 50,
  adminHref,
  renderLink = plainAccountLink,
}: ProfileSectionProps) {
  const t = text.page
  const shown = user.name.trim() || user.username
  return (
    <AccountSection title={t.profile}>
      <div className="jac-person">
        <AccountAvatar user={user} />
        <p className="jac-person-name">{shown}</p>
      </div>
      <div className="jac-rows">
        <ProfileRow text={text} field="name" value={shown} onSave={onSaveName} usernameChangeDays={usernameChangeDays} nameMax={nameMax} />
        <ProfileRow
          text={text}
          field="username"
          value={user.username}
          onSave={onSaveUsername}
          lockedUntil={usernameLockedUntil}
          usernameChangeDays={usernameChangeDays}
          nameMax={nameMax}
        />
        <div className="jac-row">
          <div className="jac-row-line">
            <span className="jac-row-label">{t.email}</span>
            <span className="jac-row-value">{user.email ?? t.noEmail}</span>
          </div>
          {user.email && user.emailConfirmed === false && <p className="jac-row-note">{(text.address ?? ADDRESS_TEXT.en).notConfirmed}</p>}
        </div>
      </div>
      {adminHref && renderLink({ href: adminHref, className: 'jac-link jac-admin-link', children: t.admin })}
    </AccountSection>
  )
}

export type Passkey = { id: string; name: string | null; createdAt: string | null }

export type PasskeysSectionProps = {
  text: AccountText
  passkeys: readonly Passkey[]
  /** The account has no password (made with Google): different words, Google is the way back in. */
  googleOnly: boolean
  /** Adds one, named `name` ("Passkey 2"); the app reloads the list before answering. */
  onAdd: (name: string) => Promise<AccountResult>
  /** `removePasskey` (kit/auth/server): REAUTH_REQUIRED when the last sign-in is more than 5 minutes ago. */
  onRemove: (id: string) => Promise<AccountResult>
}

/** Passkeys: why they matter, a warning when there are none, the list, and Add. */
export function PasskeysSection({ text, passkeys, googleOnly, onAdd, onRemove }: PasskeysSectionProps) {
  const t = text.page
  const [message, setMessage] = useState<Message>(null)
  const [busy, setBusy] = useState(false)
  const label = (passkey: Passkey, i: number) => passkey.name ?? t.passkeyName(passkeys.length - i)

  async function act(action: () => Promise<AccountResult>, done: string | null) {
    setBusy(true)
    setMessage(null)
    const result = await attempt(action)
    const refusal = (code: string, retryAfter?: number) =>
      code === 'REAUTH_REQUIRED' ? (text.passkeyPassword ?? PASSKEY_PASSWORD_TEXT.en).removeAgain : errorText(text, code, retryAfter)
    setMessage(
      result.ok ? (done ? { kind: 'success', text: done } : null) : { kind: 'error', text: refusal(result.code, result.retryAfter) },
    )
    setBusy(false)
  }

  return (
    <AccountSection title={t.passkeys}>
      <p className="jac-text">{googleOnly ? t.passkeysIntroGoogle : t.passkeysIntro}</p>
      {message && <FormMessage kind={message.kind}>{message.text}</FormMessage>}
      {passkeys.length === 0 ? (
        <FormMessage kind="warning">{googleOnly ? t.noPasskeyGoogle : t.noPasskey}</FormMessage>
      ) : (
        <ul className="jac-list">
          {passkeys.map((passkey, i) => (
            <li key={passkey.id}>
              <KeyIcon />
              <div className="jac-list-main">
                <p className="jac-list-name">{label(passkey, i)}</p>
                {passkey.createdAt && <p className="jac-list-meta">{t.added(text.date(passkey.createdAt))}</p>}
              </div>
              <button
                type="button"
                className="jac-icon-button"
                aria-label={t.removePasskey(label(passkey, i))}
                title={t.removePasskey(label(passkey, i))}
                disabled={busy}
                onClick={() => void act(() => onRemove(passkey.id), null)}
              >
                <TrashIcon />
              </button>
            </li>
          ))}
        </ul>
      )}
      <AccountButton
        icon={<KeyIcon />}
        disabled={busy}
        onClick={() => void act(() => onAdd(t.passkeyName(passkeys.length + 1)), t.passkeyAdded)}
      >
        {t.addPasskey}
      </AccountButton>
    </AccountSection>
  )
}

export type GoogleSectionProps = {
  text: AccountText
  connected: boolean
  /** Back from Google after connecting (`?connected=google`): says so, and scrolls into view. */
  justConnected?: boolean | undefined
  /** Google's `?error=` code after a failed connection. */
  initialError?: string | undefined
  /** Starts connecting Google (usually a redirect). */
  onConnect: () => Promise<AccountResult>
}

/** Google as a second way in: connected, or Connect Google. */
export function GoogleSection({ text, connected, justConnected = false, initialError, onConnect }: GoogleSectionProps) {
  const t = text.page
  const [failed, setFailed] = useState<string | null>(initialError ? errorText(text, initialError) : null)
  const [busy, setBusy] = useBusy()
  const section = useRef<HTMLElement>(null)
  const fresh = justConnected && connected
  // Back from Google: its answer is far down the page, so the section comes into view.
  useEffect(() => {
    if (fresh || initialError) section.current?.scrollIntoView({ block: 'center' })
  }, [fresh, initialError])
  return (
    <AccountSection title={t.google} sectionRef={section}>
      {fresh && <FormMessage kind="success">{t.googleJustConnected}</FormMessage>}
      {failed && <FormMessage kind="error">{failed}</FormMessage>}
      {connected ? (
        !fresh && <p className="jac-text">{t.googleConnected}</p>
      ) : (
        <>
          <p className="jac-text">{t.googleIntro}</p>
          <div className="jac-narrow">
            <GoogleButton
              label={t.connectGoogle}
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                setFailed(null)
                const result = await attempt(onConnect)
                if (result.ok) return
                setFailed(errorText(text, result.code))
                setBusy(false)
              }}
            />
          </div>
        </>
      )}
    </AccountSection>
  )
}

/** A passkey in place of a forgotten password. Give it to `PasswordSection` when the account has a passkey. */
export type PasskeyPassword = {
  /** kit/auth/server's `recentPasskey()`: this session signed in with a passkey moments ago. */
  recent: boolean
  /** Its code when a passkey was just used but can't stand in for the password (PASSKEY_TOO_NEW, PASSKEY_NOT_CHECKED). */
  code?: string | undefined
  minutes?: number | undefined
  /** Signs in with the passkey again; the app reloads (`recent` becomes true) before answering. */
  onUse: () => Promise<AccountResult>
  /** Sets the new password (kit/auth/server's `newPassword`). */
  onNew: (input: { newPassword: string }) => Promise<AccountResult>
}

export type PasswordSectionProps = {
  text: AccountText
  /** False for an account made with Google: the section offers a first password instead. */
  hasPassword: boolean
  onChange: (input: { currentPassword: string; newPassword: string }) => Promise<AccountResult>
  /** Sets a first password; the app reloads (hasPassword becomes true) before answering. */
  onSet: (input: { newPassword: string }) => Promise<AccountResult>
  /** For an account with a passkey: the way to a new password when the old one is forgotten. */
  passkey?: PasskeyPassword | undefined
  passwordMin?: number | undefined
  passwordMax?: number | undefined
}

/** Change password, or Set a password for an account made with Google. */
export function PasswordSection({
  text,
  hasPassword,
  onChange,
  onSet,
  passkey,
  passwordMin = PASSWORD.min,
  passwordMax = PASSWORD.max,
}: PasswordSectionProps) {
  const t = text.page
  const words = text.passkeyPassword ?? PASSKEY_PASSWORD_TEXT.en
  const [message, setMessage] = useState<Message>(null)
  const [busy, setBusy] = useState(false)
  // Done once: the passkey's word is spent, so the section asks for the (new) password again.
  const [spent, setSpent] = useState(false)
  const byPasskey = hasPassword && passkey?.recent === true && !spent
  const wording = (code: string) =>
    Object.hasOwn(words.errors, code) ? words.errors[code as keyof typeof words.errors] : errorText(text, code)
  const newPassword = (
    <AuthField
      label={text.fields.newPassword}
      hint={text.fields.passwordHint(passwordMin)}
      name="newPassword"
      type="password"
      password={passwordWords(text.fields)}
      autoComplete="new-password"
      minLength={passwordMin}
      maxLength={passwordMax}
      required
    />
  )

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formEl = event.currentTarget
    const form = new FormData(formEl)
    const next = String(form.get('newPassword') ?? '')
    setBusy(true)
    setMessage(null)
    const result = await attempt(() =>
      byPasskey
        ? passkey.onNew({ newPassword: next })
        : hasPassword
          ? onChange({ currentPassword: String(form.get('currentPassword') ?? ''), newPassword: next })
          : onSet({ newPassword: next }),
    )
    if (result.ok) formEl.reset()
    if (byPasskey && (result.ok || Object.hasOwn(words.errors, result.code))) setSpent(true)
    setMessage(
      result.ok
        ? { kind: 'success', text: byPasskey ? words.done : hasPassword ? t.passwordDone : t.setPasswordDone }
        : { kind: 'error', text: wording(result.code) },
    )
    setBusy(false)
  }

  return (
    <AccountSection title={hasPassword ? t.password : t.setPassword}>
      {!hasPassword && <p className="jac-text">{t.setPasswordIntro}</p>}
      {byPasskey && <p className="jac-text">{words.ready(passkey.minutes ?? 5)}</p>}
      {message ? (
        <FormMessage kind={message.kind}>{message.text}</FormMessage>
      ) : (
        hasPassword &&
        !passkey?.recent &&
        passkey?.code &&
        Object.hasOwn(words.errors, passkey.code) && <FormMessage kind="error">{wording(passkey.code)}</FormMessage>
      )}
      <form method="post" noValidate onSubmit={submit}>
        {hasPassword && !byPasskey && (
          <AuthField
            label={text.fields.currentPassword}
            name="currentPassword"
            type="password"
            password={passwordWords(text.fields)}
            autoComplete="current-password"
            required
          />
        )}
        {newPassword}
        <AccountButton type="submit" variant="quiet" disabled={busy}>
          {hasPassword ? t.passwordSubmit : t.setPassword}
        </AccountButton>
      </form>
      {hasPassword && passkey && !byPasskey && (
        <>
          <p className="jac-text">{words.forgot}</p>
          <AccountButton
            variant="quiet"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setMessage(null)
              const result = await attempt(passkey.onUse)
              setBusy(false)
              if (result.ok) setSpent(false)
              else setMessage({ kind: 'error', text: wording(result.code) })
            }}
          >
            {words.use}
          </AccountButton>
        </>
      )}
    </AccountSection>
  )
}

/**
 * How deleting is confirmed: the password, or, for an account without one (made with Google), a
 * Google sign-in from the last `minutes` (kit/auth/server's REAUTH_MINUTES and REAUTH_REQUIRED).
 * Right after a passkey sign-in (`recentPasskey()`), an account with a password uses `reauth` with `fresh: true` too.
 */
export type DeleteConfirm =
  { mode: 'password' } | { mode: 'reauth'; fresh: boolean; minutes?: number | undefined; onReauth: () => Promise<AccountResult> }

export type DangerSectionProps = {
  text: AccountText
  confirm: DeleteConfirm
  /** Deletes the account; on success the app takes the person away (the panel stays busy). */
  onDelete: (input: { password?: string }) => Promise<AccountResult>
}

/** Delete account: a red card, confirmed by the password or by a fresh Google sign-in. */
export function DangerSection({ text, confirm, onDelete }: DangerSectionProps) {
  const t = text.page
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useBusy()
  const [asking, setAsking] = useState(false)

  async function run(action: () => Promise<AccountResult>) {
    setBusy(true)
    setError(null)
    const result = await attempt(action)
    if (result.ok) return
    // No password was asked here, so "wrong password" means that the passkey sign-in was too long ago.
    const late = confirm.mode === 'reauth' && result.code === 'INVALID_PASSWORD'
    setError(late ? (text.passkeyPassword ?? PASSKEY_PASSWORD_TEXT.en).errors.PASSKEY_SIGN_IN_REQUIRED : errorText(text, result.code))
    setBusy(false)
  }

  const deleteButton = (props: { type?: 'submit' | 'button'; onClick?: () => void; label?: string }) => (
    <AccountButton variant="danger" icon={<TrashIcon />} disabled={busy} type={props.type ?? 'button'} onClick={props.onClick}>
      {props.label ?? t.dangerSubmit}
    </AccountButton>
  )

  return (
    <AccountSection title={t.danger} tone="danger">
      <p className="jac-text">{t.dangerIntro}</p>
      {error && <FormMessage kind="error">{error}</FormMessage>}
      {confirm.mode === 'password' ? (
        <form
          method="post"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            const password = String(new FormData(event.currentTarget).get('deletePassword') ?? '')
            if (!password) return setError(errorText(text, 'INVALID_PASSWORD'))
            void run(() => onDelete({ password }))
          }}
        >
          <AuthField
            label={t.dangerConfirm}
            name="deletePassword"
            type="password"
            password={passwordWords(text.fields)}
            autoComplete="current-password"
            required
          />
          {deleteButton({ type: 'submit' })}
        </form>
      ) : !confirm.fresh ? (
        <>
          <p className="jac-text">{t.dangerReauth(confirm.minutes ?? 5)}</p>
          <div className="jac-narrow">
            <GoogleButton label={t.reauthGoogle} disabled={busy} onClick={() => void run(confirm.onReauth)} />
          </div>
        </>
      ) : (
        <>
          <p className="jac-text">{t.dangerReady(confirm.minutes ?? 5)}</p>
          {asking ? (
            // Cancel takes the first button's place and the focus, so a double press never deletes.
            <div className="jac-actions">
              <AccountButton variant="quiet" disabled={busy} autoFocus onClick={() => setAsking(false)}>
                {t.cancel}
              </AccountButton>
              {deleteButton({ label: t.dangerAreYouSure, onClick: () => void run(() => onDelete({})) })}
            </div>
          ) : (
            deleteButton({ onClick: () => setAsking(true) })
          )}
        </>
      )}
    </AccountSection>
  )
}

export type AccountPageProps = {
  text: AccountText
  user: AccountUser
  onSignOut: () => void | Promise<void>
  /** Just signed up (`?welcome=1`): with no passkey yet, the page asks for one first. */
  welcome?: boolean | undefined
  profile: Omit<ProfileSectionProps, 'text' | 'user' | 'renderLink'>
  passkeys: Omit<PasskeysSectionProps, 'text' | 'googleOnly'>
  /** Leave out when Google sign-in isn't set up. */
  google?: Omit<GoogleSectionProps, 'text'> | undefined
  password: Omit<PasswordSectionProps, 'text'>
  danger: Omit<DangerSectionProps, 'text'>
  /** Their address was removed and they haven't been told (kit/auth/server's `addressNotice`): called when they press "Got it". */
  addressRemoved?: (() => void) | undefined
  /** The app's own cards, after Profile (notifications, then an app callout). */
  afterProfile?: ReactNode
  renderLink?: AccountLink | undefined
}

/**
 * The account page, in a fixed order: title and Sign out, the welcome note, Profile, the app's own
 * cards, Passkeys, Google, Password, Delete account.
 */
export function AccountPage({
  text,
  user,
  onSignOut,
  welcome = false,
  profile,
  passkeys,
  google,
  password,
  danger,
  addressRemoved,
  afterProfile,
  renderLink,
}: AccountPageProps) {
  return (
    <div className="jac-page">
      <AccountHeader text={text} onSignOut={onSignOut} />
      {addressRemoved && <AddressRemovedNotice text={text} username={user.username} onSeen={addressRemoved} />}
      {welcome && passkeys.passkeys.length === 0 && <FormMessage kind="success">{text.page.welcome}</FormMessage>}
      <ProfileSection text={text} user={user} renderLink={renderLink} {...profile} />
      {afterProfile}
      <PasskeysSection text={text} googleOnly={!password.hasPassword} {...passkeys} />
      {google && <GoogleSection text={text} {...google} />}
      <PasswordSection text={text} {...password} />
      <DangerSection text={text} {...danger} />
    </div>
  )
}
