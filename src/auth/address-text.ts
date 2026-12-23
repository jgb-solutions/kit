/**
 * The words of "An account already uses this address. Is it yours?", of the note its first owner sees, and of the
 * way back in offered right after sign-up, in our three languages. No dependency and no framework: a Svelte
 * page shows the same words as kit/account's panels.
 *
 *   import { ADDRESS_TEXT } from '@jgb-solutions/kit/auth/address-text'
 */
export type AddressText = {
  question: {
    title: string
    yes: string
    yesBody: string
    submit: string
    passkey: string
    no: string
    noBody: string
    create: string
  }
  /** Shown once to the owner of an account whose address was removed. */
  notice: { title: string; body: string; username: (username: string) => string; wasYou: string; wasYouBody: string; ok: string }
  /** Beside an address nobody confirmed, on the account page. */
  notConfirmed: string
  /** Right after sign-up, for an account with no address, no Google and no passkey. */
  recovery: { title: string; body: string; google: string; passkey: string; skip: string }
  errors: Readonly<
    Record<'ADDRESS_QUESTION_EXPIRED' | 'ADDRESS_PROOF_REQUIRED' | 'ADDRESS_OTHER_ACCOUNT' | 'GOOGLE_ALREADY_CONNECTED', string>
  >
}

export const ADDRESS_TEXT: Readonly<Record<'en' | 'fr' | 'es', AddressText>> = {
  en: {
    question: {
      title: 'An account already uses this address. Is it yours?',
      yes: 'Yes, it’s mine',
      yesBody: 'Enter its password or use its passkey. We’ll connect Google to it.',
      submit: 'Connect Google',
      passkey: 'Use its passkey',
      no: 'No, or I can’t get into it',
      noBody: 'The other account loses this address and keeps everything else.',
      create: 'Go on with a new account',
    },
    notice: {
      title: 'Your email address was removed from this account',
      body: 'Someone confirmed with Google that it’s theirs. Your username, password and everything you saved are still here.',
      username: (username) => `From now on, sign in with your username: ${username}`,
      wasYou: 'Was that you?',
      wasYouBody: 'You now have two accounts. To keep this one, delete the new one, then connect Google here.',
      ok: 'Got it',
    },
    notConfirmed: 'Not confirmed',
    recovery: {
      title: 'Keep a way back in',
      body: 'If you forget your password, we have no way to know this account is yours. Google or a passkey lets you back in.',
      google: 'Connect Google',
      passkey: 'Add a passkey',
      skip: 'Not now',
    },
    errors: {
      ADDRESS_QUESTION_EXPIRED: 'That took too long. Continue with Google again.',
      ADDRESS_PROOF_REQUIRED: 'Enter the account’s password, or use its passkey.',
      ADDRESS_OTHER_ACCOUNT: 'That passkey opens another account. Use the one for this address.',
      GOOGLE_ALREADY_CONNECTED: 'That account already has another Google account. Sign in with that one, or go on with a new account.',
    },
  },
  fr: {
    question: {
      title: 'Un compte utilise déjà cette adresse. Est-ce le vôtre ?',
      yes: 'Oui, c’est le mien',
      yesBody: 'Entrez son mot de passe ou utilisez sa clé d’accès. Nous y connecterons Google.',
      submit: 'Connecter Google',
      passkey: 'Utiliser sa clé d’accès',
      no: 'Non, ou je n’arrive pas à y entrer',
      noBody: 'L’autre compte perd cette adresse et garde tout le reste.',
      create: 'Continuer avec un nouveau compte',
    },
    notice: {
      title: 'Votre adresse courriel a été retirée de ce compte',
      body: 'Quelqu’un a confirmé avec Google qu’elle est à lui. Votre nom d’utilisateur, votre mot de passe et tout ce que vous avez enregistré sont toujours là.',
      username: (username) => `Désormais, connectez-vous avec votre nom d’utilisateur : ${username}`,
      wasYou: 'C’était vous ?',
      wasYouBody: 'Vous avez maintenant deux comptes. Pour garder celui-ci, supprimez le nouveau, puis connectez Google ici.',
      ok: 'Compris',
    },
    notConfirmed: 'Non confirmée',
    recovery: {
      title: 'Gardez un moyen de revenir',
      body: 'Si vous oubliez votre mot de passe, rien ne nous dira que ce compte est à vous. Google ou une clé d’accès vous permet d’y revenir.',
      google: 'Connecter Google',
      passkey: 'Ajouter une clé d’accès',
      skip: 'Pas maintenant',
    },
    errors: {
      ADDRESS_QUESTION_EXPIRED: 'Le délai est passé. Continuez de nouveau avec Google.',
      ADDRESS_PROOF_REQUIRED: 'Entrez le mot de passe du compte, ou utilisez sa clé d’accès.',
      ADDRESS_OTHER_ACCOUNT: 'Cette clé d’accès ouvre un autre compte. Utilisez celle du compte qui a cette adresse.',
      GOOGLE_ALREADY_CONNECTED:
        'Ce compte a déjà un autre compte Google. Connectez-vous avec celui-là, ou continuez avec un nouveau compte.',
    },
  },
  es: {
    question: {
      title: 'Una cuenta ya usa esta dirección. ¿Es suya?',
      yes: 'Sí, es mía',
      yesBody: 'Escriba su contraseña o use su llave de acceso. Conectaremos Google a esa cuenta.',
      submit: 'Conectar Google',
      passkey: 'Usar su llave de acceso',
      no: 'No, o no puedo entrar en ella',
      noBody: 'La otra cuenta pierde esta dirección y conserva todo lo demás.',
      create: 'Seguir con una cuenta nueva',
    },
    notice: {
      title: 'Se quitó su correo electrónico de esta cuenta',
      body: 'Alguien confirmó con Google que esa dirección es suya. Su usuario, su contraseña y todo lo que guardó siguen aquí.',
      username: (username) => `A partir de ahora, inicie sesión con su usuario: ${username}`,
      wasYou: '¿Fue usted?',
      wasYouBody: 'Ahora tiene dos cuentas. Para conservar esta, elimine la nueva y después conecte Google aquí.',
      ok: 'Entendido',
    },
    notConfirmed: 'Sin confirmar',
    recovery: {
      title: 'Asegure cómo volver a entrar',
      body: 'Si olvida su contraseña, no tendremos cómo saber que esta cuenta es suya. Con Google o una llave de acceso podrá volver a entrar.',
      google: 'Conectar Google',
      passkey: 'Agregar una llave de acceso',
      skip: 'Ahora no',
    },
    errors: {
      ADDRESS_QUESTION_EXPIRED: 'Pasó demasiado tiempo. Continúe con Google otra vez.',
      ADDRESS_PROOF_REQUIRED: 'Escriba la contraseña de la cuenta o use su llave de acceso.',
      ADDRESS_OTHER_ACCOUNT: 'Esa llave de acceso abre otra cuenta. Use la de la cuenta que tiene esta dirección.',
      GOOGLE_ALREADY_CONNECTED: 'Esa cuenta ya tiene otra cuenta de Google. Entra con esa, o sigue con una cuenta nueva.',
    },
  },
}
