import { useState, type ReactNode } from 'react'
import { ActivityIndicator, Image, Pressable, Text, TextInput, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { ADDRESS_TEXT } from '../../auth/address-text'
import { avatarInitials, avatarSrc, displayNameProblem, PASSWORD, USERNAME, usernameErrorCode } from '../../auth/rules'
import { attempt, type AccountResult } from '../result'
import { errorText, passwordWords, type AccountText } from '../text'

/**
 * kit/account/native: the same account screen for Expo apps: one column, sign in or
 * create an account when signed out, the profile when signed in. Same words (AccountText) and the
 * same actions as the web pages; the app changes only the theme.
 */
export type AccountNativeTheme = {
  colors: {
    page: string
    surface: string
    raised: string
    /** Field and card borders. */
    border: string
    text: string
    muted: string
    /** Buttons and fills; `brandInk` must read on it. */
    brand: string
    brandInk: string
    /** Brand-coloured text and links on the page. */
    accent: string
    /** Errors, and the danger button's colour. */
    bad: string
    badInk: string
  }
  radius: { control: number; button: number }
  fonts?: { display?: string | undefined; body?: string | undefined } | undefined
}

/** Dark: near-black greys, with the kit's brand. */
export const accountNativeDark: AccountNativeTheme = {
  colors: {
    page: '#0b0b0e',
    surface: '#15151a',
    raised: '#212127',
    border: 'rgba(238, 238, 241, 0.16)',
    text: '#eeeef1',
    muted: '#aaaab2',
    brand: '#2f54c8',
    brandInk: '#ffffff',
    accent: '#9db0f2',
    bad: '#ff7a6b',
    badInk: '#17171c',
  },
  radius: { control: 12, button: 999 },
}

export const accountNativeLight: AccountNativeTheme = {
  colors: {
    page: '#f4f4f6',
    surface: '#ffffff',
    raised: '#ececf0',
    border: '#a9a9b4',
    text: '#17171c',
    muted: '#5b5b66',
    brand: '#2f54c8',
    brandInk: '#ffffff',
    accent: '#2a4bb3',
    bad: '#b42318',
    badInk: '#ffffff',
  },
  radius: { control: 12, button: 999 },
}

type Action<Input = void> = (input: Input) => Promise<AccountResult>
type Themed = { theme: AccountNativeTheme }

const font = (theme: AccountNativeTheme, kind: 'display' | 'body') => {
  const family = theme.fonts?.[kind]
  return family ? { fontFamily: family } : null
}

export type NativeFieldProps = Themed & {
  label: string
  hint?: string | undefined
  value: string
  onChangeText: (value: string) => void
  secure?: boolean | undefined
  /** On a secure field: the words of the Show/Hide button (kit/account's passwordWords). */
  reveal?: { show: string; hide: string } | undefined
  autoComplete?: 'username' | 'email' | 'current-password' | 'new-password' | 'name' | 'off' | undefined
  keyboardType?: 'default' | 'email-address' | undefined
  /** Names start with capitals; usernames, emails and passwords never. */
  capitalize?: 'none' | 'words' | undefined
  maxLength?: number | undefined
}

/** A labelled input, 48 points tall; its hint under it. */
export function NativeField({
  theme,
  label,
  hint,
  value,
  onChangeText,
  secure,
  reveal,
  autoComplete,
  keyboardType = 'default',
  capitalize = 'none',
  maxLength,
}: NativeFieldProps) {
  const c = theme.colors
  const [shown, setShown] = useState(false)
  return (
    <View style={{ gap: 6 }}>
      <Text style={[{ color: c.text, fontSize: 15, fontWeight: '600' }, font(theme, 'body')]}>{label}</Text>
      <View style={{ justifyContent: 'center' }}>
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={hint}
          value={value}
          onChangeText={onChangeText}
          secureTextEntry={secure && !shown}
          autoComplete={autoComplete}
          keyboardType={keyboardType}
          autoCapitalize={capitalize}
          autoCorrect={false}
          maxLength={maxLength}
          placeholderTextColor={c.muted}
          style={[
            {
              minHeight: 48,
              borderRadius: theme.radius.control,
              borderWidth: 1,
              borderColor: c.border,
              backgroundColor: c.surface,
              color: c.text,
              paddingHorizontal: 14,
              paddingRight: secure && reveal ? 72 : 14,
              fontSize: 16,
            },
            font(theme, 'body'),
          ]}
        />
        {secure && reveal ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? reveal.hide : reveal.show}
            onPress={() => setShown(!shown)}
            hitSlop={4}
            style={{ position: 'absolute', right: 0, minWidth: 64, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={[{ color: c.muted, fontSize: 14, fontWeight: '700' }, font(theme, 'body')]}>
              {shown ? reveal.hide : reveal.show}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {hint ? <Text style={[{ color: c.muted, fontSize: 13 }, font(theme, 'body')]}>{hint}</Text> : null}
    </View>
  )
}

export type NativeButtonProps = Themed & {
  label: string
  onPress: () => void
  variant?: 'primary' | 'quiet' | 'danger' | undefined
  /** Shows a spinner and ignores presses. */
  busy?: boolean | undefined
  disabled?: boolean | undefined
  accessibilityLabel?: string | undefined
}

/**
 * A button at least 44 points tall (Apple's and Google's touch size), shaped by theme.radius.button.
 * Danger is an outline in the error colour, so it never looks like the brand's main action.
 */
export function NativeButton({
  theme,
  label,
  onPress,
  variant = 'quiet',
  busy = false,
  disabled = false,
  accessibilityLabel,
}: NativeButtonProps) {
  const c = theme.colors
  const [background, ink, border] =
    variant === 'primary'
      ? [c.brand, c.brandInk, c.brand]
      : variant === 'danger'
        ? ['transparent', c.bad, c.bad]
        : [c.raised, c.text, c.border]
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44,
        borderRadius: theme.radius.button,
        borderWidth: 1,
        borderColor: border,
        backgroundColor: background,
        paddingHorizontal: 18,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.6 : pressed ? 0.8 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator color={ink} />
      ) : (
        <Text style={[{ color: ink, fontSize: 16, fontWeight: '700', textAlign: 'center' }, font(theme, 'body')]}>{label}</Text>
      )}
    </Pressable>
  )
}

/** "Continue with Google": Google's own white button with its mark (Google's branding rules), whatever the app's colours. */
export function NativeGoogleButton({ label, onPress, busy = false }: { label: string; onPress: () => void; busy?: boolean | undefined }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: '#dadce0',
        backgroundColor: pressed ? '#f8f9fa' : '#ffffff',
        flexDirection: 'row',
        gap: 12,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 16,
        opacity: busy ? 0.6 : 1,
      })}
    >
      <Svg width={18} height={18} viewBox="0 0 48 48" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <Path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <Path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <Path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
      </Svg>
      <Text style={{ color: '#1f1f1f', fontSize: 15, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  )
}

/** An error, read out at once. */
export function NativeError({ theme, message }: Themed & { message: string | null }) {
  if (!message) return null
  return (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={[{ color: theme.colors.bad, fontSize: 15, lineHeight: 21 }, font(theme, 'body')]}
    >
      {message}
    </Text>
  )
}

/** A calm note in a box: why the person is here, or a confirmation. */
export function NativeNotice({ theme, children }: Themed & { children: ReactNode }) {
  const c = theme.colors
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ padding: 14, borderRadius: 14, borderCurve: 'continuous', borderWidth: 1, borderColor: c.border, backgroundColor: c.raised }}
    >
      <Text style={[{ color: c.text, fontSize: 15, lineHeight: 21 }, font(theme, 'body')]}>{children}</Text>
    </View>
  )
}

function Heading({ theme, children, size = 24 }: Themed & { children: ReactNode; size?: number }) {
  return (
    <Text
      accessibilityRole="header"
      style={[{ color: theme.colors.text, fontSize: size, fontWeight: size > 20 ? '800' : '700' }, font(theme, 'display')]}
    >
      {children}
    </Text>
  )
}

function Muted({ theme, children }: Themed & { children: ReactNode }) {
  return <Text style={[{ color: theme.colors.muted, fontSize: 14, lineHeight: 20 }, font(theme, 'body')]}>{children}</Text>
}

/** The question's own errors, worded by the app or by the kit. */
function addressError(text: AccountText, code: string): string | undefined {
  const { errors } = text.address ?? ADDRESS_TEXT.en
  return Object.entries(errors).find(([name]) => name === code)?.[1]
}

/** One action at a time; its error worded by the app's text. A success leaves the rest to the app. */
function useRun(text: AccountText) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function run(action: () => Promise<AccountResult>): Promise<boolean> {
    setBusy(true)
    setError(null)
    const result = await attempt(action)
    setBusy(false)
    if (!result.ok) setError(addressError(text, result.code) ?? errorText(text, result.code, result.retryAfter))
    return result.ok
  }
  return { error, setError, busy, run }
}

export type SignInOrUpProps = Themed & {
  text: AccountText
  /** The intro under "Sign in" (the app's own words: what an account gives). */
  signInIntro: string
  /** Why the person was sent here ("Sign in to follow Daily News"). */
  reason?: string | undefined
  google?: Action | undefined
  /** Leave out where passkeys can't work on this device. */
  passkey?: Action | undefined
  onSignIn: Action<{ login: string; password: string }>
  onSignUp: Action<{ username: string; email: string; password: string }>
  rules?: { usernameMin: number; usernameMax: number; passwordMin: number; passwordMax: number } | undefined
  /** Start in sign-up mode. */
  initialMode?: 'in' | 'up' | undefined
}

/**
 * Signed out: title and intro, the reason, Google, a passkey and "or" (sign-in), the
 * fields, the no-email note (sign-up), the error, the button, and the link to the other mode.
 */
export function SignInOrUp({
  theme,
  text,
  signInIntro,
  reason,
  google,
  passkey,
  onSignIn,
  onSignUp,
  rules = { usernameMin: USERNAME.min, usernameMax: USERNAME.max, passwordMin: PASSWORD.min, passwordMax: PASSWORD.max },
  initialMode = 'in',
}: SignInOrUpProps) {
  const [mode, setMode] = useState<'in' | 'up'>(initialMode)
  const [login, setLogin] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { error, setError, busy, run } = useRun(text)
  const c = theme.colors

  async function submit() {
    if (mode === 'up') {
      const code = usernameErrorCode(login.trim().toLowerCase())
      if (code) return setError(errorText(text, code))
      if (password.length < rules.passwordMin) return setError(errorText(text, 'PASSWORD_TOO_SHORT'))
    }
    const ok = await run(() =>
      mode === 'in'
        ? onSignIn({ login: login.trim(), password })
        : onSignUp({ username: login.trim().toLowerCase(), email: email.trim(), password }),
    )
    if (ok) setPassword('')
  }

  return (
    <View style={{ gap: 16 }}>
      <Heading theme={theme}>{mode === 'in' ? text.signIn.title : text.signUp.title}</Heading>
      <Text style={[{ color: c.muted, fontSize: 15, lineHeight: 21 }, font(theme, 'body')]}>
        {mode === 'in' ? signInIntro : text.signUp.intro}
      </Text>
      {reason ? <NativeNotice theme={theme}>{reason}</NativeNotice> : null}
      {google ? <NativeGoogleButton label={text.signIn.google} busy={busy} onPress={() => void run(google)} /> : null}
      {mode === 'in' && passkey ? (
        <>
          <NativeButton theme={theme} label={text.signIn.passkey} disabled={busy} onPress={() => void run(passkey)} />
          <Text style={[{ color: c.muted, textAlign: 'center' }, font(theme, 'body')]}>{text.signIn.or}</Text>
        </>
      ) : null}
      <NativeField
        theme={theme}
        label={mode === 'in' ? text.fields.login : text.fields.username}
        hint={mode === 'up' ? text.fields.usernameHint(rules.usernameMin, rules.usernameMax) : undefined}
        value={login}
        onChangeText={setLogin}
        autoComplete="username"
        maxLength={mode === 'up' ? rules.usernameMax : undefined}
      />
      {mode === 'up' ? (
        <NativeField
          theme={theme}
          label={text.fields.email}
          hint={text.fields.emailHint}
          value={email}
          onChangeText={setEmail}
          autoComplete="email"
          keyboardType="email-address"
        />
      ) : null}
      <NativeField
        theme={theme}
        label={text.fields.password}
        hint={mode === 'up' ? text.fields.passwordHint(rules.passwordMin) : undefined}
        value={password}
        onChangeText={setPassword}
        secure
        reveal={passwordWords(text.fields)}
        autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
        maxLength={rules.passwordMax}
      />
      {mode === 'up' ? (
        <Text style={[{ color: c.muted, fontSize: 13, lineHeight: 19 }, font(theme, 'body')]}>{text.signUp.recovery}</Text>
      ) : null}
      <NativeError theme={theme} message={error} />
      <NativeButton
        theme={theme}
        variant="primary"
        busy={busy}
        label={mode === 'in' ? text.signIn.submit : text.signUp.submit}
        onPress={() => void submit()}
      />
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          setMode(mode === 'in' ? 'up' : 'in')
          setError(null)
        }}
        style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center' }}
      >
        <Text style={[{ color: c.muted, fontSize: 15 }, font(theme, 'body')]}>
          {mode === 'in' ? text.signIn.noAccount : text.signUp.haveAccount}{' '}
          <Text style={{ color: c.accent, fontWeight: '700' }}>{mode === 'in' ? text.signIn.createOne : text.signUp.signIn}</Text>
        </Text>
      </Pressable>
    </View>
  )
}

export type AddressInUseProps = Themed & {
  text: AccountText
  /** The address Google confirmed (kit/auth/expo's `googleAddress`). */
  email: string
  /** "Yes", with the account's password: `connectGoogleAddress({ password })`. */
  onConnect: Action<{ password: string }>
  /** "Yes", with its passkey: `connectGoogleAddress({ passkeys })`. Leave out where passkeys can't work on this device. */
  passkey?: Action | undefined
  /** "No": `newGoogleAddressAccount()`. Leave out when new accounts are closed (`canCreate`). */
  onNew?: Action | undefined
  /** Back to the sign-in screen, with nothing changed. */
  onBack: () => void
  /** The words on the way back, such as "Back". */
  back: string
}

/** "An account already uses this address. Is it yours?": yes, with its password or passkey, or no. */
export function AddressInUse({ theme, text, email, onConnect, passkey, onNew, onBack, back }: AddressInUseProps) {
  const t = (text.address ?? ADDRESS_TEXT.en).question
  const [password, setPassword] = useState('')
  const { error, busy, run } = useRun(text)
  const c = theme.colors
  return (
    <View style={{ gap: 16 }}>
      <Heading theme={theme}>{t.title}</Heading>
      <Text style={[{ color: c.text, fontSize: 15, lineHeight: 21, fontWeight: '700' }, font(theme, 'body')]}>{email}</Text>
      <Heading theme={theme} size={18}>
        {t.yes}
      </Heading>
      <Muted theme={theme}>{t.yesBody}</Muted>
      <NativeField
        theme={theme}
        label={text.fields.password}
        value={password}
        onChangeText={setPassword}
        secure
        reveal={passwordWords(text.fields)}
        autoComplete="current-password"
        maxLength={PASSWORD.max}
      />
      <NativeError theme={theme} message={error} />
      <NativeButton theme={theme} variant="primary" busy={busy} label={t.submit} onPress={() => void run(() => onConnect({ password }))} />
      {passkey ? <NativeButton theme={theme} label={t.passkey} disabled={busy} onPress={() => void run(passkey)} /> : null}
      {onNew ? (
        <>
          <Heading theme={theme} size={18}>
            {t.no}
          </Heading>
          <Muted theme={theme}>{t.noBody}</Muted>
          <NativeButton theme={theme} label={t.create} disabled={busy} onPress={() => void run(onNew)} />
        </>
      ) : null}
      <NativeButton theme={theme} label={back} disabled={busy} onPress={onBack} />
    </View>
  )
}

/** A person's picture (https only) or initials. Decorative: the name is written next to it. */
export function NativeAvatar({
  theme,
  user,
  size = 56,
}: Themed & { user: { name: string; username: string; image?: string | null | undefined }; size?: number }) {
  const src = avatarSrc(user.image, size)
  const c = theme.colors
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
        backgroundColor: c.raised,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {src ? (
        <Image source={{ uri: src }} style={{ width: size, height: size }} />
      ) : (
        <Text style={{ color: c.text, fontSize: Math.round(size * 0.36), fontWeight: '700' }}>{avatarInitials(user)}</Text>
      )}
    </View>
  )
}

type SaveResult = AccountResult | { ok: false; code: 'USERNAME_CHANGED_RECENTLY'; until?: string | undefined }

function NativeProfileRow({
  theme,
  text,
  field,
  value,
  onSave,
  lockedUntil,
  usernameChangeDays,
  nameMax,
}: Themed & {
  text: AccountText
  field: 'name' | 'username'
  value: string
  onSave: (value: string) => Promise<SaveResult>
  lockedUntil?: string | null | undefined
  usernameChangeDays: number
  nameMax: number
}) {
  const t = text.page
  const c = theme.colors
  const [editing, setEditing] = useState(false)
  const [typed, setTyped] = useState(value)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const label = field === 'username' ? t.username : t.displayName

  async function save() {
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
    } else if (result.code === 'USERNAME_CHANGED_RECENTLY' && 'until' in result && result.until)
      setError(t.usernameWait(text.date(result.until)))
    else setError(errorText(text, result.code))
  }

  if (editing)
    return (
      <View style={{ gap: 10 }}>
        <NativeField
          theme={theme}
          label={label}
          hint={field === 'username' ? t.usernameRule(usernameChangeDays) : t.displayNameHint}
          value={typed}
          onChangeText={setTyped}
          autoComplete={field === 'username' ? 'username' : 'name'}
          capitalize={field === 'username' ? 'none' : 'words'}
          maxLength={field === 'username' ? USERNAME.max : nameMax}
        />
        <NativeError theme={theme} message={error} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <NativeButton theme={theme} variant="primary" busy={busy} label={t.save} onPress={() => void save()} />
          <NativeButton
            theme={theme}
            disabled={busy}
            label={t.cancel}
            onPress={() => {
              setEditing(false)
              setError(null)
            }}
          />
        </View>
      </View>
    )
  return (
    <View style={{ gap: 4 }}>
      <Text style={[{ color: c.muted, fontSize: 13 }, font(theme, 'body')]}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Text selectable style={[{ flex: 1, color: c.text, fontSize: 17 }, font(theme, 'body')]}>
          {field === 'username' ? `@${value}` : value}
        </Text>
        {lockedUntil ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={field === 'username' ? t.editUsername : t.editName}
            hitSlop={8}
            onPress={() => {
              setTyped(value)
              setNotice(null)
              setEditing(true)
            }}
            style={({ pressed }) => ({ minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, opacity: pressed ? 0.6 : 1 })}
          >
            <Text style={[{ color: c.text, fontSize: 15, fontWeight: '700', textDecorationLine: 'underline' }, font(theme, 'body')]}>
              {t.edit}
            </Text>
          </Pressable>
        )}
      </View>
      {lockedUntil ? (
        <Text style={[{ color: c.muted, fontSize: 13 }, font(theme, 'body')]}>{t.usernameNextChange(text.date(lockedUntil))}</Text>
      ) : null}
      {notice ? <Text style={[{ color: c.text, fontSize: 15 }, font(theme, 'body')]}>{notice}</Text> : null}
    </View>
  )
}

export type NativeDeleteConfirm = { mode: 'password' } | { mode: 'reauth'; fresh: boolean; minutes?: number | undefined; onReauth: Action }

export type AccountProfileProps = Themed & {
  text: AccountText
  user: { name: string; username: string; email: string | null; image?: string | null | undefined }
  onSaveName: (name: string) => Promise<SaveResult>
  onSaveUsername: (username: string) => Promise<SaveResult>
  usernameLockedUntil?: string | null | undefined
  usernameChangeDays?: number | undefined
  nameMax?: number | undefined
  /** Adds a passkey. Leave out where passkeys can't work on this device. */
  onAddPasskey?: Action | undefined
  /** The account has no password (made with Google). */
  googleOnly: boolean
  /** Leave out when Google sign-in isn't set up. */
  google?: { connected: boolean; onConnect: Action } | undefined
  /** The app's own buttons (My home, Manage on the website), above Sign out. */
  links?: ReactNode
  onSignOut: () => void | Promise<void>
  deleteConfirm: NativeDeleteConfirm
  /** Deletes the account; on success the app signs out and leaves this screen. */
  onDelete: Action<{ password?: string }>
}

/**
 * Signed in: the avatar and Profile, name and username with Change, the email,
 * passkeys, Google, the app's links, Sign out, and Delete account behind a second step.
 */
export function AccountProfile({
  theme,
  text,
  user,
  onSaveName,
  onSaveUsername,
  usernameLockedUntil,
  usernameChangeDays = 30,
  nameMax = 50,
  onAddPasskey,
  googleOnly,
  google,
  links,
  onSignOut,
  deleteConfirm,
  onDelete,
}: AccountProfileProps) {
  const t = text.page
  const c = theme.colors
  const [passkeyNote, setPasskeyNote] = useState<string | null>(null)
  const [googleNote, setGoogleNote] = useState<{ kind: 'error' | 'done'; text: string } | null>(null)
  const [googleBusy, setGoogleBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [asking, setAsking] = useState(false)
  const [password, setPassword] = useState('')
  const del = useRun(text)

  return (
    <View style={{ gap: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <NativeAvatar theme={theme} user={user} />
        <Heading theme={theme}>{t.profile}</Heading>
      </View>
      <NativeProfileRow
        theme={theme}
        text={text}
        field="name"
        value={user.name.trim() || user.username}
        onSave={onSaveName}
        usernameChangeDays={usernameChangeDays}
        nameMax={nameMax}
      />
      <NativeProfileRow
        theme={theme}
        text={text}
        field="username"
        value={user.username}
        onSave={onSaveUsername}
        lockedUntil={usernameLockedUntil}
        usernameChangeDays={usernameChangeDays}
        nameMax={nameMax}
      />
      <View style={{ gap: 4 }}>
        <Text style={[{ color: c.muted, fontSize: 13 }, font(theme, 'body')]}>{t.email}</Text>
        <Text selectable style={[{ color: c.text, fontSize: 17 }, font(theme, 'body')]}>
          {user.email ?? t.noEmail}
        </Text>
      </View>
      {onAddPasskey ? (
        <View style={{ gap: 8 }}>
          <Heading theme={theme} size={17}>
            {t.passkeys}
          </Heading>
          <Muted theme={theme}>{googleOnly ? t.passkeysIntroGoogle : t.passkeysIntro}</Muted>
          <NativeButton
            theme={theme}
            label={t.addPasskey}
            onPress={() => {
              setPasskeyNote(null)
              void attempt(onAddPasskey).then((result) => setPasskeyNote(result.ok ? t.passkeyAdded : errorText(text, result.code)))
            }}
          />
          {passkeyNote ? <Text style={[{ color: c.text, fontSize: 15 }, font(theme, 'body')]}>{passkeyNote}</Text> : null}
        </View>
      ) : null}
      {google ? (
        <View style={{ gap: 8 }}>
          <Heading theme={theme} size={17}>
            {t.google}
          </Heading>
          {googleNote ? (
            <Text
              accessibilityLiveRegion="polite"
              style={[{ color: googleNote.kind === 'error' ? c.bad : c.text, fontSize: 15 }, font(theme, 'body')]}
            >
              {googleNote.text}
            </Text>
          ) : null}
          {google.connected ? (
            googleNote?.kind === 'done' ? null : (
              <Muted theme={theme}>{t.googleConnected}</Muted>
            )
          ) : (
            <>
              <Muted theme={theme}>{t.googleIntro}</Muted>
              <NativeGoogleButton
                label={t.connectGoogle}
                busy={googleBusy}
                onPress={async () => {
                  setGoogleNote(null)
                  setGoogleBusy(true)
                  const result = await attempt(google.onConnect)
                  setGoogleBusy(false)
                  setGoogleNote(
                    result.ok ? { kind: 'done', text: t.googleJustConnected } : { kind: 'error', text: errorText(text, result.code) },
                  )
                }}
              />
            </>
          )}
        </View>
      ) : null}
      {links}
      <NativeButton theme={theme} label={t.signOut} onPress={() => void onSignOut()} />

      <View style={{ gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border }}>
        <Heading theme={theme} size={17}>
          {t.danger}
        </Heading>
        <Muted theme={theme}>{t.dangerIntro}</Muted>
        {!deleting ? (
          <NativeButton theme={theme} variant="danger" label={t.danger} onPress={() => setDeleting(true)} />
        ) : deleteConfirm.mode === 'reauth' && !deleteConfirm.fresh ? (
          <>
            <Muted theme={theme}>{t.dangerReauth(deleteConfirm.minutes ?? 5)}</Muted>
            <NativeError theme={theme} message={del.error} />
            <NativeGoogleButton label={t.reauthGoogle} busy={del.busy} onPress={() => void del.run(deleteConfirm.onReauth)} />
          </>
        ) : (
          <>
            {deleteConfirm.mode === 'password' ? (
              <NativeField
                theme={theme}
                label={t.dangerConfirm}
                value={password}
                onChangeText={setPassword}
                secure
                reveal={passwordWords(text.fields)}
                autoComplete="current-password"
              />
            ) : (
              <Muted theme={theme}>{t.dangerReady(deleteConfirm.minutes ?? 5)}</Muted>
            )}
            <NativeError theme={theme} message={del.error} />
            {asking ? (
              // Cancel takes the first button's place, so a double tap never deletes.
              <View style={{ gap: 10 }}>
                <NativeButton
                  theme={theme}
                  disabled={del.busy}
                  label={t.cancel}
                  onPress={() => {
                    setAsking(false)
                    setPassword('')
                  }}
                />
                <NativeButton
                  theme={theme}
                  variant="danger"
                  busy={del.busy}
                  label={t.dangerAreYouSure}
                  onPress={async () => {
                    const ok = await del.run(() => onDelete(deleteConfirm.mode === 'password' ? { password } : {}))
                    // A refused password is typed again; it never stays in memory longer than needed.
                    if (!ok) {
                      setPassword('')
                      setAsking(false)
                    }
                  }}
                />
              </View>
            ) : (
              <NativeButton
                theme={theme}
                variant="danger"
                label={t.dangerSubmit}
                onPress={() => {
                  if (deleteConfirm.mode === 'password' && !password) return del.setError(errorText(text, 'INVALID_PASSWORD'))
                  setAsking(true)
                }}
              />
            )}
          </>
        )}
      </View>
    </View>
  )
}

export { accountTextEn, errorText, type AccountText } from '../text'
export { ACCOUNT_ERROR_TEXT, type AccountErrorText } from '../error-text'
export { PASSKEY_PASSWORD_TEXT, type PasskeyPasswordText } from '../passkey-text'
export type { AccountResult } from '../result'
