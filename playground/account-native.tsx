import { createRoot } from 'react-dom/client'
import { ScrollView, View } from 'react-native'
import {
  AccountProfile,
  AddressInUse,
  accountNativeDark,
  accountNativeLight,
  accountTextEn,
  NativeButton,
  SignInOrUp,
  type AccountNativeTheme,
  type AccountResult,
} from '../src/account/native'

/**
 * kit/account/native on react-native-web, for the review screenshots of the Expo screen.
 * `?theme=nightcast|tidepool`, `?view=sign-in|sign-up|address|profile`.
 */
const params = new URLSearchParams(location.search)
const view = params.get('view') ?? 'sign-in'
const theme: AccountNativeTheme =
  params.get('theme') === 'tidepool'
    ? {
        ...accountNativeLight,
        colors: { ...accountNativeLight.colors, page: '#eef5f3', brand: '#0f766e', accent: '#0b5f58' },
        fonts: { display: "'Bricolage Grotesque', Figtree, sans-serif", body: 'Figtree, sans-serif' },
      }
    : { ...accountNativeDark, colors: { ...accountNativeDark.colors, brand: '#d42320', accent: '#fd7466', bad: '#fd7466' } }

const answer = async (code?: string): Promise<AccountResult> => (code ? { ok: false, code } : { ok: true })

function Screen() {
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.page }}
      contentContainerStyle={{ padding: 16, paddingBottom: 60, alignItems: 'center' }}
    >
      <View style={{ width: '100%', maxWidth: 480 }}>
        {view === 'profile' ? (
          <AccountProfile
            theme={theme}
            text={accountTextEn}
            user={{ name: 'Ada Lovelace', username: 'ada', email: null }}
            onSaveName={() => answer()}
            onSaveUsername={() => answer()}
            onAddPasskey={() => answer()}
            googleOnly={false}
            google={{ connected: false, onConnect: () => answer() }}
            links={<NativeButton theme={theme} label="Manage on the website" onPress={() => {}} />}
            onSignOut={() => {}}
            deleteConfirm={{ mode: 'password' }}
            onDelete={() => answer('INVALID_PASSWORD')}
          />
        ) : view === 'address' ? (
          <AddressInUse
            theme={theme}
            text={accountTextEn}
            email="ada@example.com"
            onConnect={() => answer('INVALID_PASSWORD')}
            passkey={() => answer('ADDRESS_OTHER_ACCOUNT')}
            onNew={() => answer()}
            onBack={() => {}}
            back="Back"
          />
        ) : (
          <SignInOrUp
            theme={theme}
            text={accountTextEn}
            initialMode={view === 'sign-up' ? 'up' : 'in'}
            signInIntro="Your favorites and followed podcasts, the same here and on the website."
            reason="Sign in to follow Daily News."
            google={() => answer('google')}
            passkey={() => answer('passkeyCancelled')}
            onSignIn={() => answer('INVALID_EMAIL_OR_PASSWORD')}
            onSignUp={() => answer()}
          />
        )}
      </View>
    </ScrollView>
  )
}

createRoot(document.getElementById('root')!).render(<Screen />)
