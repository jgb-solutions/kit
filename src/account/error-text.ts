/**
 * Words for ordinary mistakes at sign-in and sign-up, and for a limit that lasts longer than a minute, in our three languages:
 * `AccountText`'s `moreErrors`. The app's own `errors` win. An app that keeps the kit's English gets these without it.
 */
export type AccountErrorText = {
  /** TOO_MANY_REQUESTS, with the real wait. */
  wait: (minutes: number) => string
  errors: Readonly<Record<'INVALID_EMAIL' | 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL', string>>
}

export const ACCOUNT_ERROR_TEXT: Readonly<Record<'en' | 'fr' | 'es', AccountErrorText>> = {
  en: {
    wait: (minutes) => `Too many tries. Try again in ${minutes} minutes.`,
    errors: {
      INVALID_EMAIL: 'That email address isn’t complete. Check it and try again.',
      USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'An account already uses this email.',
    },
  },
  fr: {
    wait: (minutes) => `Trop d’essais. Réessayez dans ${minutes} minutes.`,
    errors: {
      INVALID_EMAIL: 'Cette adresse e-mail n’est pas complète. Vérifiez-la et réessayez.',
      USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'Un compte utilise déjà cette adresse e-mail.',
    },
  },
  es: {
    wait: (minutes) => `Demasiados intentos. Vuelva a intentarlo en ${minutes} minutos.`,
    errors: {
      INVALID_EMAIL: 'Esa dirección de correo no está completa. Revísela y vuelva a intentarlo.',
      USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'Ya hay una cuenta con ese correo.',
    },
  },
}
