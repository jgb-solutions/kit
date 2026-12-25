/**
 * kit/account: the sign-in, sign-up and account pages every app shares (the owner's rule: one
 * layout, the same everywhere). Import the stylesheet once ('@jgb-solutions/kit/account/styles.css'),
 * wrap the pages in <AccountRoot theme={…}>, and give each panel its words (AccountText) and actions.
 * Actions answer `{ ok: true } | { ok: false, code }` (kit/auth/server's AuthResult); the kit words the
 * code with the app's text, and never shows a raw error.
 */
export { AccountRoot, accountTheme, type AccountRootProps, type AccountScheme, type AccountTheme } from './theme'
export { accountTextEn, errorText, passwordWords, type AccountText, type PasswordWords } from './text'
export {
  AccountAvatar,
  AccountButton,
  AuthCard,
  AuthField,
  FormMessage,
  GoogleButton,
  GoogleMark,
  Notice,
  OrDivider,
  plainAccountLink,
  type AccountButtonProps,
  type AccountLink,
  type AccountResult,
  type AuthFieldProps,
  type MessageKind,
} from './ui'
export {
  DEFAULT_SIGN_UP_RULES,
  SignedInPanel,
  SignInPanel,
  SignUpPanel,
  type SignInPanelProps,
  type SignUpPanelProps,
  type SignUpRules,
} from './SignIn'
export { AddressInUsePanel, AddressRemovedNotice, RecoveryPanel, type AddressInUsePanelProps, type RecoveryPanelProps } from './Address'
export { ADDRESS_TEXT, type AddressText } from '../auth/address-text'
export { ACCOUNT_ERROR_TEXT, type AccountErrorText } from './error-text'
export { PASSKEY_PASSWORD_TEXT, type PasskeyPasswordText } from './passkey-text'
export {
  AccountHeader,
  AccountPage,
  AccountSection,
  DangerSection,
  GoogleSection,
  PasskeysSection,
  PasswordSection,
  ProfileSection,
  type AccountPageProps,
  type AccountUser,
  type DangerSectionProps,
  type DeleteConfirm,
  type GoogleSectionProps,
  type Passkey,
  type PasskeyPassword,
  type PasskeysSectionProps,
  type PasswordSectionProps,
  type ProfileSectionProps,
  type SaveResult,
} from './AccountPage'
