/**
 * Every word the admin frame shows, in one typed object, in the kit's four languages. An app passes
 * its own, or one of these with a few lines changed: `{ ...adminFrameTextEn, search: 'Search orders' }`.
 */
export type AdminFrameText = {
  /** The skip link, first on the page. */
  skip: string
  /** The menu button that opens the nav on phones and tablets. */
  menu: string
  closeMenu: string
  /** The nav's name for screen readers. */
  navigation: string
  /** The search field's placeholder and the search button's name. */
  search: string
  /** Read after a number badge in the nav ("12" → "12 pending"). */
  pending: (count: string) => string
  /** The page header's back link when the app gives no label. */
  back: string
  previous: string
  next: string
  /** The toasts' region name, and their close button. */
  notifications: string
  dismiss: string
}

export const adminFrameTextEn: AdminFrameText = {
  skip: 'Skip to content',
  menu: 'Menu',
  closeMenu: 'Close menu',
  navigation: 'Admin',
  search: 'Search',
  pending: (count) => `${count} pending`,
  back: 'Back',
  previous: 'Previous',
  next: 'Next',
  notifications: 'Notifications',
  dismiss: 'Dismiss',
}

export const adminFrameTextFr: AdminFrameText = {
  skip: 'Aller au contenu',
  menu: 'Menu',
  closeMenu: 'Fermer le menu',
  navigation: 'Administration',
  search: 'Rechercher',
  pending: (count) => `${count} en attente`,
  back: 'Retour',
  previous: 'Précédent',
  next: 'Suivant',
  notifications: 'Notifications',
  dismiss: 'Fermer',
}

export const adminFrameTextEs: AdminFrameText = {
  skip: 'Ir al contenido',
  menu: 'Menú',
  closeMenu: 'Cerrar el menú',
  navigation: 'Administración',
  search: 'Buscar',
  pending: (count) => `${count} pendientes`,
  back: 'Volver',
  previous: 'Anterior',
  next: 'Siguiente',
  notifications: 'Notificaciones',
  dismiss: 'Cerrar',
}

export const adminFrameTextHt: AdminFrameText = {
  skip: 'Ale nan kontni an',
  menu: 'Meni',
  closeMenu: 'Fèmen meni an',
  navigation: 'Administrasyon',
  search: 'Chèche',
  pending: (count) => `${count} ap tann`,
  back: 'Retounen',
  previous: 'Anvan',
  next: 'Pwochen',
  notifications: 'Notifikasyon',
  dismiss: 'Fèmen',
}
