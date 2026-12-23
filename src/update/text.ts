/** The note's words. */
export interface UpdateText {
  ready: string
  /** Instead of `ready`, when a page broke. */
  needed: string
  update: string
  close: string
}

export const UPDATE_TEXT_EN: UpdateText = {
  ready: 'A new version is ready.',
  needed: 'This page needs the new version.',
  update: 'Update',
  close: 'Close',
}
export const UPDATE_TEXT_FR: UpdateText = {
  ready: 'Une nouvelle version est prête.',
  needed: 'Nouvelle version requise.',
  update: 'Mettre à jour',
  close: 'Fermer',
}
export const UPDATE_TEXT_ES: UpdateText = {
  ready: 'Hay una nueva versión.',
  needed: 'Hace falta la nueva versión.',
  update: 'Actualizar',
  close: 'Cerrar',
}
export const UPDATE_TEXT = { en: UPDATE_TEXT_EN, fr: UPDATE_TEXT_FR, es: UPDATE_TEXT_ES }
