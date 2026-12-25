/**
 * The words around a forgotten password on the account page, when a passkey can stand in for it, in our three
 * languages: `AccountText`'s `passkeyPassword`.
 */
export type PasskeyPasswordText = {
  /** Under "Change password", for someone who has a passkey. */
  forgot: string
  use: string
  /** Signed in with the passkey moments ago: no current password asked. */
  ready: (minutes: number) => string
  /** Done. Passkeys and Google stay as they were, so the person checks theirs. */
  done: string
  /** Removing a passkey takes a recent sign-in (kit/auth/server's REAUTH_REQUIRED). */
  removeAgain: string
  /** Adding a passkey takes a sign-in from the last day (Better Auth's SESSION_NOT_FRESH). English when left out. */
  addAgain?: string | undefined
  errors: Readonly<Record<'PASSKEY_SIGN_IN_REQUIRED' | 'PASSKEY_TOO_NEW' | 'PASSKEY_NOT_CHECKED', string>>
}

export const PASSKEY_PASSWORD_TEXT: Readonly<Record<'en' | 'fr' | 'es', PasskeyPasswordText>> = {
  en: {
    forgot: 'Forgot your password? Use your passkey to set a new one.',
    use: 'Use my passkey',
    ready: (minutes) =>
      `You used your passkey less than ${minutes} minutes ago, so you can set a new password without the old one. Your other devices will be signed out.`,
    done: 'Password changed. Your other devices are signed out. Check above that you know every passkey, and remove any you don’t.',
    removeAgain:
      'For your safety, sign out, sign in again, then remove the passkey within 5 minutes. If you see this again, sign in with your password or Google.',
    addAgain:
      'For your safety, sign out, sign in again with your password or Google, then add the passkey. If you can’t sign in with either, stay signed in.',
    errors: {
      PASSKEY_SIGN_IN_REQUIRED: 'That was more than 5 minutes ago. Use your passkey again.',
      PASSKEY_TOO_NEW: 'You added this passkey less than 7 days ago, so it can’t replace your password yet. Use an older one.',
      PASSKEY_NOT_CHECKED: 'Your device didn’t check that it’s you. Use a passkey with your fingerprint, face or PIN.',
    },
  },
  fr: {
    forgot: 'Mot de passe oublié ? Utilisez votre clé d’accès pour en choisir un nouveau.',
    use: 'Utiliser ma clé d’accès',
    ready: (minutes) =>
      `Vous avez utilisé votre clé d’accès il y a moins de ${minutes} minutes : vous pouvez choisir un nouveau mot de passe sans l’ancien. Vos autres appareils seront déconnectés.`,
    done: 'Mot de passe changé. Vos autres appareils sont déconnectés. Vérifiez plus haut que vous connaissez chaque clé d’accès, et retirez les autres.',
    removeAgain:
      'Pour votre sécurité, déconnectez-vous, reconnectez-vous, puis retirez la clé d’accès dans les 5 minutes. Si ce message revient, connectez-vous avec votre mot de passe ou Google.',
    addAgain:
      'Pour votre sécurité, déconnectez-vous, reconnectez-vous avec votre mot de passe ou Google, puis ajoutez la clé d’accès. Si vous ne pouvez utiliser ni l’un ni l’autre, restez connecté.',
    errors: {
      PASSKEY_SIGN_IN_REQUIRED: 'C’était il y a plus de 5 minutes. Utilisez de nouveau votre clé d’accès.',
      PASSKEY_TOO_NEW:
        'Vous avez ajouté cette clé d’accès il y a moins de 7 jours : elle ne peut pas encore remplacer votre mot de passe. Utilisez-en une plus ancienne.',
      PASSKEY_NOT_CHECKED:
        'Votre appareil n’a pas vérifié que c’est bien vous. Utilisez une clé d’accès avec votre empreinte, votre visage ou votre code.',
    },
  },
  es: {
    forgot: '¿Olvidó su contraseña? Use su llave de acceso para elegir una nueva.',
    use: 'Usar mi llave de acceso',
    ready: (minutes) =>
      `Usó su llave de acceso hace menos de ${minutes} minutos, así que puede elegir una contraseña nueva sin la anterior. Se cerrará la sesión en sus otros dispositivos.`,
    done: 'Contraseña cambiada. Se cerró la sesión en sus otros dispositivos. Compruebe arriba que conoce cada llave de acceso y quite las que no.',
    removeAgain:
      'Por su seguridad, cierre la sesión, vuelva a entrar y quite la llave de acceso en los 5 minutos siguientes. Si vuelve a ver este mensaje, entre con su contraseña o con Google.',
    addAgain:
      'Por su seguridad, cierre la sesión, vuelva a entrar con su contraseña o con Google y añada la llave de acceso. Si no puede entrar de ninguna de las dos formas, no cierre la sesión.',
    errors: {
      PASSKEY_SIGN_IN_REQUIRED: 'Eso fue hace más de 5 minutos. Use su llave de acceso otra vez.',
      PASSKEY_TOO_NEW:
        'Añadió esta llave de acceso hace menos de 7 días, así que todavía no puede reemplazar su contraseña. Use una más antigua.',
      PASSKEY_NOT_CHECKED: 'Su dispositivo no comprobó que es usted. Use una llave de acceso con su huella, su cara o su PIN.',
    },
  },
}
