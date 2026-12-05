import { useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { avatarInitials, avatarSrc } from '../auth/rules'

import { attempt, type AccountResult } from './result'
import { passwordWords, type PasswordWords } from './text'

export { attempt, passwordWords, type AccountResult, type PasswordWords }

/**
 * How links are drawn, so any router works: TanStack's <Link>, or a plain <a> (the default).
 * `href` is always a path the app gave the kit.
 */
export type AccountLink = (props: { href: string; className: string; children: ReactNode }) => ReactNode
export const plainAccountLink: AccountLink = ({ href, className, children }) => (
  <a href={href} className={className}>
    {children}
  </a>
)

// Lucide's icons (ISC licence): key-round, log-out, trash-2, eye, eye-off, info. Decorative: the button names itself.
function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}
export const KeyIcon = () => (
  <Svg>
    <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
    <circle cx="16.5" cy="7.5" r=".5" fill="currentColor" />
  </Svg>
)
export const SignOutIcon = () => (
  <Svg>
    <path d="m16 17 5-5-5-5" />
    <path d="M21 12H9" />
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
  </Svg>
)
export const TrashIcon = () => (
  <Svg>
    <path d="M3 6h18" />
    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    <path d="M10 11v6" />
    <path d="M14 11v6" />
  </Svg>
)
export const EyeIcon = () => (
  <Svg>
    <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
)
export const EyeOffIcon = () => (
  <Svg>
    <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
    <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
    <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
    <path d="m2 2 20 20" />
  </Svg>
)
export const InfoIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 16v-4" />
    <path d="M12 8h.01" />
  </Svg>
)

/** Google's "G" in its four colours (Google's sign-in branding: the mark unchanged, on white). */
export function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

/** The frame of the sign-in pages: one centred card, an h1, and a footer line under it. */
export function AuthCard({
  title,
  intro,
  footer,
  children,
}: {
  title: string
  intro?: string | undefined
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="jac-auth">
      <div className="jac-card">
        <h1 className="jac-title">{title}</h1>
        {intro && <p className="jac-intro">{intro}</p>}
        <div className="jac-card-body">{children}</div>
      </div>
      {footer && <p className="jac-footer">{footer}</p>}
    </div>
  )
}

export type AuthFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string
  name: string
  hint?: string | undefined
  /** Shown under the input, announced, and describing it. */
  error?: string | null | undefined
  /** On a password field: an eye button to show what was typed, and a hint while Caps Lock is on. */
  password?: PasswordWords | undefined
  inputRef?: Ref<HTMLInputElement> | undefined
}

/** A labelled input; its error and hint describe it (aria-describedby). */
export function AuthField({ label, hint, error, id, password, inputRef, type, onKeyDown, onKeyUp, onBlur, ...input }: AuthFieldProps) {
  const auto = useId()
  const fieldId = id ?? `jac-${auto}`
  const [shown, setShown] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
  const reveal = password && type === 'password'
  const describedBy = [error ? `${fieldId}-error` : '', capsLock ? `${fieldId}-caps` : '', hint ? `${fieldId}-hint` : '']
    .filter(Boolean)
    .join(' ')
  // getModifierState is the only way to read Caps Lock; phones' keyboards show it themselves.
  const readCaps = (event: KeyboardEvent<HTMLInputElement>) => {
    if (reveal) setCapsLock(event.getModifierState('CapsLock'))
  }
  const field = (
    <input
      id={fieldId}
      ref={inputRef}
      className="jac-input"
      type={reveal && shown ? 'text' : type}
      aria-describedby={describedBy || undefined}
      aria-invalid={error ? true : undefined}
      onKeyDown={(event) => {
        readCaps(event)
        onKeyDown?.(event)
      }}
      onKeyUp={(event) => {
        readCaps(event)
        onKeyUp?.(event)
      }}
      onBlur={(event) => {
        setCapsLock(false)
        onBlur?.(event)
      }}
      {...input}
    />
  )
  return (
    <div className="jac-field">
      <label htmlFor={fieldId} className="jac-label">
        {label}
      </label>
      {reveal ? (
        <div className="jac-input-wrap">
          {field}
          <button
            type="button"
            className="jac-reveal"
            aria-label={shown ? password.hide : password.show}
            aria-pressed={shown}
            aria-controls={fieldId}
            onClick={() => setShown(!shown)}
          >
            {shown ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        </div>
      ) : (
        field
      )}
      {capsLock && reveal && (
        <p id={`${fieldId}-caps`} className="jac-hint" data-kind="warning">
          {password.capsLock}
        </p>
      )}
      {error && (
        <p id={`${fieldId}-error`} role="alert" className="jac-field-error">
          {error}
        </p>
      )}
      {hint && (
        <p id={`${fieldId}-hint`} className="jac-hint">
          {hint}
        </p>
      )}
    </div>
  )
}

export type MessageKind = 'error' | 'success' | 'warning'

/** An error (an alert, read out at once), a success or a warning (a status). */
export function FormMessage({ kind, children }: { kind: MessageKind; children: ReactNode }) {
  return (
    <p role={kind === 'error' ? 'alert' : 'status'} className="jac-message" data-kind={kind}>
      {children}
    </p>
  )
}

/** Why the visitor is here ("Sign in to save it"), at the top of sign-in and sign-up: calm, not an error. */
export function Notice({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div role="status" className="jac-notice">
      <InfoIcon />
      <div>
        <p>{children}</p>
        {action}
      </div>
    </div>
  )
}

export type AccountButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'quiet' | 'danger'
  /** As wide as its card. */
  block?: boolean
  icon?: ReactNode
}

/** A button that says what it does ("Add a passkey", "Delete my account"). */
export function AccountButton({ variant = 'primary', block = false, icon, type = 'button', children, ...rest }: AccountButtonProps) {
  return (
    <button
      type={type}
      className="jac-button"
      data-variant={variant === 'primary' ? undefined : variant}
      data-block={block ? '' : undefined}
      {...rest}
    >
      {icon}
      {children}
    </button>
  )
}

/** "Continue with Google": Google's own white button. The app's `onClick` starts Google's sign-in. */
export function GoogleButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean | undefined }) {
  return (
    <button type="button" className="jac-google" onClick={onClick} disabled={disabled}>
      <GoogleMark />
      {label}
    </button>
  )
}

/** "— or —" between the quick ways in and the form. */
export function OrDivider({ label }: { label: string }) {
  return <p className="jac-or">{label}</p>
}

/** A person's picture (https only, kit/auth/rules' avatarSrc) or initials. Decorative: the name is written next to it. */
export function AccountAvatar({
  user,
  size = 56,
}: {
  user: { name: string; username: string; image?: string | null | undefined }
  size?: number
}) {
  const src = avatarSrc(user.image, size)
  return (
    <span className="jac-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} aria-hidden="true">
      {src ? <img src={src} alt="" width={size} height={size} referrerPolicy="no-referrer" /> : avatarInitials(user)}
    </span>
  )
}
