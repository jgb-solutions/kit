import { ACCOUNT_ERROR_TEXT, type AccountErrorText } from './error-text'
import { PASSKEY_PASSWORD_TEXT, type PasskeyPasswordText } from './passkey-text'
import type { AddressText } from '../auth/address-text'

/**
 * Every word the account screens show, in one typed object. The kit ships English (`accountTextEn`);
 * an app passes its own translation, or English with a few lines changed:
 *
 *   const text = { ...accountTextEn, signUp: { ...accountTextEn.signUp, intro: 'Free, and optional.' } }
 *
 * Words that hold a number or a name are functions, so every language can place them where it needs.
 */
export type AccountText = {
  signIn: {
    title: string
    submit: string
    passkey: string
    google: string
    or: string
    noAccount: string
    createOne: string
    /** @deprecated Unused since 0.8.1: the footer's "Create one" is the only link to sign-up. */
    newHere?: string | undefined
    /** No emails are sent, so there is no reset link: a passkey, or the site's team, is the way back in. */
    forgot: string
  }
  signUp: {
    title: string
    intro: string
    submit: string
    haveAccount: string
    signIn: string
    recovery: string
  }
  signedIn: { title: string; body: string }
  fields: {
    login: string
    username: string
    usernameHint: (min: number, max: number) => string
    email: string
    emailHint: string
    password: string
    currentPassword: string
    newPassword: string
    passwordHint: (min: number) => string
    /** The eye button on password fields (optional: English when left out). */
    showPassword?: string | undefined
    hidePassword?: string | undefined
    /** Shown under a password field while Caps Lock is on. */
    capsLock?: string | undefined
  }
  page: {
    title: string
    signOut: string
    welcome: string
    profile: string
    displayName: string
    displayNameHint: string
    username: string
    usernameRule: (days: number) => string
    email: string
    noEmail: string
    edit: string
    editName: string
    editUsername: string
    save: string
    cancel: string
    nameSaved: string
    usernameSaved: (username: string) => string
    usernameNextChange: (date: string) => string
    usernameWait: (date: string) => string
    admin: string
    passkeys: string
    passkeysIntro: string
    passkeysIntroGoogle: string
    noPasskey: string
    noPasskeyGoogle: string
    addPasskey: string
    passkeyAdded: string
    passkeyName: (number: number) => string
    removePasskey: (name: string) => string
    added: (date: string) => string
    google: string
    googleConnected: string
    googleIntro: string
    connectGoogle: string
    googleJustConnected: string
    password: string
    passwordSubmit: string
    passwordDone: string
    setPassword: string
    setPasswordIntro: string
    setPasswordDone: string
    danger: string
    dangerIntro: string
    dangerConfirm: string
    dangerSubmit: string
    /** An account without a password: a fresh Google sign-in proves it's them (kit/auth/server's REAUTH_REQUIRED). */
    dangerReauth: (minutes: number) => string
    reauthGoogle: string
    /** Signed in again moments ago: one more press deletes. */
    dangerReady: (minutes: number) => string
    dangerAreYouSure: string
  }
  /** Words for the error codes the actions answer (`{ ok: false, code }`); `fallback` for any other. */
  errors: Readonly<Record<string, string>> & { fallback: string }
  /** The words around an address someone else confirmed (`ADDRESS_TEXT[language]`); English when left out. */
  address?: AddressText | undefined
  /** The words of a forgotten password when a passkey can stand in (`PASSKEY_PASSWORD_TEXT[language]`); English when left out. */
  passkeyPassword?: PasskeyPasswordText | undefined
  /** Words for ordinary mistakes and for a longer wait (`ACCOUNT_ERROR_TEXT[language]`); see there for an app that leaves it out. */
  moreErrors?: AccountErrorText | undefined
  /** A date from the server (ISO), as the page shows it ("Dec 5, 2026"). */
  date: (iso: string) => string
}

const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })

/** The words of a password field's eye button and Caps Lock hint. */
export type PasswordWords = { show: string; hide: string; capsLock: string }

/** The app's words for password fields, English where its translation leaves them out. */
export function passwordWords(fields: {
  showPassword?: string | undefined
  hidePassword?: string | undefined
  capsLock?: string | undefined
}): PasswordWords {
  return {
    show: fields.showPassword ?? 'Show password',
    hide: fields.hidePassword ?? 'Hide password',
    capsLock: fields.capsLock ?? 'Caps Lock is on.',
  }
}

export const accountTextEn: AccountText = {
  signIn: {
    title: 'Sign in',
    submit: 'Sign in',
    passkey: 'Sign in with a passkey',
    google: 'Continue with Google',
    or: 'or',
    noAccount: 'No account yet?',
    createOne: 'Create one',
    forgot: 'Forgot your password? Sign in with a passkey, or ask the site’s team to set a new one.',
  },
  signUp: {
    title: 'Create an account',
    intro: 'Free, and optional: everything here works without an account.',
    submit: 'Create my account',
    haveAccount: 'Already have an account?',
    signIn: 'Sign in',
    recovery:
      'We never send email, so there is no reset link. Add a passkey once your account is ready: it signs you in if you forget your password.',
  },
  signedIn: { title: 'Signed in', body: 'Taking you back…' },
  fields: {
    login: 'Username or email',
    username: 'Username',
    usernameHint: (min, max) => `${min}–${max} characters: letters, digits, dots and underscores.`,
    email: 'Email (optional)',
    emailHint: 'Only to sign in with it. We never send you email.',
    password: 'Password',
    currentPassword: 'Current password',
    newPassword: 'New password',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    capsLock: 'Caps Lock is on.',
    passwordHint: (min) => `At least ${min} characters.`,
  },
  page: {
    title: 'Your account',
    signOut: 'Sign out',
    welcome: 'Your account is ready. Add a passkey now: it signs you in if you forget your password.',
    profile: 'Profile',
    displayName: 'Name',
    displayNameHint: 'Shown on your account. Change it any time.',
    username: 'Username',
    usernameRule: (days) => `You can change your username once every ${days} days. Your old one stays reserved for you for ${days} days.`,
    email: 'Email',
    noEmail: 'None',
    edit: 'Change',
    editName: 'Change your name',
    editUsername: 'Change your username',
    save: 'Save',
    cancel: 'Cancel',
    nameSaved: 'Name saved.',
    usernameSaved: (username) => `Your username is now @${username}. Use it to sign in from now on.`,
    usernameNextChange: (date) => `You can change it again on ${date}.`,
    usernameWait: (date) => `You changed your username recently. You can change it again on ${date}.`,
    admin: 'Open the admin panel',
    passkeys: 'Passkeys',
    passkeysIntro: 'A passkey signs you in with your fingerprint, face or device PIN, and it signs you in if you forget your password.',
    passkeysIntroGoogle: 'A passkey signs you in with your fingerprint, face or device PIN, without going through Google.',
    noPasskey: 'No passkey yet. Without one, only the site’s team can set a new password if you forget yours.',
    noPasskeyGoogle: 'No passkey yet. You sign in with Google; a passkey is a quicker way in on this device.',
    addPasskey: 'Add a passkey',
    passkeyAdded: 'Passkey added.',
    passkeyName: (number) => `Passkey ${number}`,
    removePasskey: (name) => `Remove ${name}`,
    added: (date) => `Added ${date}`,
    google: 'Google',
    googleConnected: 'Google is connected: you can sign in with Google too.',
    googleIntro: 'Connect your Google account to sign in with Google as well.',
    connectGoogle: 'Connect Google',
    googleJustConnected: 'Google connected. You can now sign in with Google too.',
    password: 'Change password',
    passwordSubmit: 'Change password',
    passwordDone: 'Password changed. Your other devices are signed out.',
    setPassword: 'Set a password',
    setPasswordIntro: 'You sign in with Google. Add a password to also sign in with your username.',
    setPasswordDone: 'Password set. You can now also sign in with your username.',
    danger: 'Delete account',
    dangerIntro: 'This deletes your account and everything saved in it, at once. It can’t be undone.',
    dangerConfirm: 'Type your password to confirm',
    dangerSubmit: 'Delete my account',
    dangerReauth: (minutes) => `To confirm it’s you, sign in with Google again. You then have ${minutes} minutes to delete your account.`,
    reauthGoogle: 'Sign in with Google again',
    dangerReady: (minutes) => `You signed in again less than ${minutes} minutes ago, so you can delete your account now.`,
    dangerAreYouSure: 'Yes, delete it',
  },
  errors: {
    INVALID_USERNAME_OR_PASSWORD: 'Wrong username or password.',
    INVALID_EMAIL_OR_PASSWORD: 'Wrong username, email or password.',
    INVALID_PASSWORD: 'That password is wrong.',
    USERNAME_IS_ALREADY_TAKEN: 'That username is taken. Try another one.',
    USER_ALREADY_EXISTS: 'An account already uses this email.',
    USERNAME_TOO_SHORT: 'That username is too short.',
    USERNAME_TOO_LONG: 'That username is too long.',
    INVALID_USERNAME: 'Use letters, digits, dots and underscores only.',
    PASSWORD_TOO_SHORT: 'That password is too short.',
    PASSWORD_TOO_LONG: 'That password is too long.',
    BANNED_USER: 'This account is suspended.',
    TOO_MANY_REQUESTS: 'Too many tries. Wait a minute and try again.',
    REAUTH_REQUIRED: 'For your safety, sign in with Google again, then delete your account.',
    UNAUTHORIZED: 'You were signed out. Sign in again.',
    passkeyCancelled: 'The passkey wasn’t used. Try again when you’re ready.',
    passkeyUnsupported: 'This browser can’t use passkeys.',
    ACCOUNT_NOT_LINKED:
      'An account already uses this address. Sign in with your username and password first, then connect Google from your account page.',
    GOOGLE_ALREADY_LINKED: 'That Google account is already connected to another account.',
    GOOGLE_EMAIL_NOT_CONFIRMED: 'Google didn’t confirm this address, so it can’t be used here.',
    signup_disabled: 'New accounts are closed for now. If you already have one, sign in with your username.',
    google: 'Google sign-in didn’t work. Try again, or sign in with your username.',
    SAME_USERNAME: 'That’s already your username.',
    USERNAME_CHANGED_RECENTLY: 'You changed your username recently. Try again later.',
    NAME_EMPTY: 'Enter a name.',
    NAME_TOO_LONG: 'That name is too long.',
    NAME_CHARACTERS: 'Use letters, digits and punctuation only.',
    fallback: 'Something went wrong. Try again.',
  },
  date: (iso) => {
    const date = new Date(iso)
    return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date)
  },
}

const wordIn = (words: Readonly<Record<string, string>> | undefined, code: string) =>
  words && Object.hasOwn(words, code) ? words[code] : undefined

/**
 * The words for an action's error code: the app's own, then the kit's in the app's language, or `fallback`. With `retryAfter`
 * (seconds, from the action's answer), a limit that lasts longer than a minute says how long.
 */
export function errorText(text: AccountText, code: string | undefined, retryAfter?: number): string {
  if (code === undefined) return text.errors.fallback
  // An app that words `fallback` itself may speak another language: it gets no English it didn't ask for.
  const english = text.errors.fallback === accountTextEn.errors.fallback
  const own = wordIn(text.errors, code)
  if (code === 'TOO_MANY_REQUESTS' && retryAfter !== undefined && retryAfter > 60) {
    const more = text.moreErrors ?? (english && own === accountTextEn.errors.TOO_MANY_REQUESTS ? ACCOUNT_ERROR_TEXT.en : undefined)
    if (more) return more.wait(Math.ceil(retryAfter / 60))
  }
  if (own !== undefined) return own
  if (code === 'SESSION_NOT_FRESH')
    return text.passkeyPassword?.addAgain ?? (english ? PASSKEY_PASSWORD_TEXT.en.addAgain : undefined) ?? text.errors.fallback
  return (
    wordIn(text.moreErrors?.errors, code) ??
    // Better Auth's newer name for the same refusal
    (code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' ? wordIn(text.errors, 'USER_ALREADY_EXISTS') : undefined) ??
    (english ? wordIn(ACCOUNT_ERROR_TEXT.en.errors, code) : undefined) ??
    text.errors.fallback
  )
}
