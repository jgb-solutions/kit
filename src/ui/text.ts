/**
 * The words the kit's own components say, in the four languages every app ships (kit/i18n's
 * locales). One object per language, each its own export, so a page bundles only the one it uses.
 * An app passes them to the components that speak (`<Spinner label={text.loading} />`) and may
 * replace any of them.
 */
export type UiText = {
  loading: string
  close: string
  dismiss: string
  back: string
  menu: string
  more: string
  search: string
  clear: string
  previous: string
  next: string
  seeAll: string
  noResults: string
  tryAgain: string
  required: string
  optional: string
  showPassword: string
  hidePassword: string
  copy: string
  copied: string
  share: string
  /** `{network}` is replaced by the network's name: "Share on WhatsApp". */
  shareOn: string
  shareByEmail: string
  copyLink: string
  linkCopied: string
  /** The phone's own share sheet. */
  shareMore: string
}

export const uiTextEn: UiText = {
  loading: 'Loading',
  close: 'Close',
  dismiss: 'Dismiss',
  back: 'Back',
  menu: 'Menu',
  more: 'More',
  search: 'Search',
  clear: 'Clear',
  previous: 'Previous',
  next: 'Next',
  seeAll: 'See all',
  noResults: 'No results',
  tryAgain: 'Try again',
  required: 'Required',
  optional: 'Optional',
  showPassword: 'Show password',
  hidePassword: 'Hide password',
  copy: 'Copy',
  copied: 'Copied',
  share: 'Share',
  shareOn: 'Share on {network}',
  shareByEmail: 'Share by email',
  copyLink: 'Copy link',
  linkCopied: 'Link copied',
  shareMore: 'More ways to share',
}

export const uiTextFr: UiText = {
  loading: 'Chargement',
  close: 'Fermer',
  dismiss: 'Ignorer',
  back: 'Retour',
  menu: 'Menu',
  more: 'Plus',
  search: 'Rechercher',
  clear: 'Effacer',
  previous: 'Précédent',
  next: 'Suivant',
  seeAll: 'Tout voir',
  noResults: 'Aucun résultat',
  tryAgain: 'Réessayer',
  required: 'Obligatoire',
  optional: 'Facultatif',
  showPassword: 'Afficher le mot de passe',
  hidePassword: 'Masquer le mot de passe',
  copy: 'Copier',
  copied: 'Copié',
  share: 'Partager',
  shareOn: 'Partager sur {network}',
  shareByEmail: 'Partager par e-mail',
  copyLink: 'Copier le lien',
  linkCopied: 'Lien copié',
  shareMore: 'Plus d’options de partage',
}

export const uiTextEs: UiText = {
  loading: 'Cargando',
  close: 'Cerrar',
  dismiss: 'Descartar',
  back: 'Atrás',
  menu: 'Menú',
  more: 'Más',
  search: 'Buscar',
  clear: 'Borrar',
  previous: 'Anterior',
  next: 'Siguiente',
  seeAll: 'Ver todo',
  noResults: 'Sin resultados',
  tryAgain: 'Reintentar',
  required: 'Obligatorio',
  optional: 'Opcional',
  showPassword: 'Mostrar contraseña',
  hidePassword: 'Ocultar contraseña',
  copy: 'Copiar',
  copied: 'Copiado',
  share: 'Compartir',
  shareOn: 'Compartir en {network}',
  shareByEmail: 'Compartir por correo',
  copyLink: 'Copiar enlace',
  linkCopied: 'Enlace copiado',
  shareMore: 'Más formas de compartir',
}

/** Haitian Creole. To be read by a native speaker before 1.0. */
export const uiTextHt: UiText = {
  loading: 'Ap chaje',
  close: 'Fèmen',
  dismiss: 'Retire',
  back: 'Tounen',
  menu: 'Meni',
  more: 'Plis',
  search: 'Chèche',
  clear: 'Efase',
  previous: 'Anvan',
  next: 'Apre',
  seeAll: 'Wè tout',
  noResults: 'Pa gen rezilta',
  tryAgain: 'Eseye ankò',
  required: 'Obligatwa',
  optional: 'Opsyonèl',
  showPassword: 'Montre modpas la',
  hidePassword: 'Kache modpas la',
  copy: 'Kopye',
  copied: 'Kopye',
  share: 'Pataje',
  shareOn: 'Pataje sou {network}',
  shareByEmail: 'Pataje pa imèl',
  copyLink: 'Kopye lyen an',
  linkCopied: 'Lyen an kopye',
  shareMore: 'Plis fason pou pataje',
}
