/** The note's words. */
export interface UpdateText {
  ready: string
  /** Instead of `ready`, when a page broke. */
  needed: string
  /** For `warning`, on a site that plays something. */
  sound: string
  update: string
  close: string
}

export const UPDATE_TEXT_EN: UpdateText = {
  ready: 'A new version is ready.',
  needed: 'Update to open this page.',
  sound: 'The sound will stop.',
  update: 'Update',
  close: 'Close',
}
export const UPDATE_TEXT_FR: UpdateText = {
  ready: 'Une nouvelle version est prête.',
  needed: 'Mettez à jour pour ouvrir cette page.',
  sound: 'Le son s’arrêtera.',
  update: 'Mettre à jour',
  close: 'Fermer',
}
export const UPDATE_TEXT_ES: UpdateText = {
  ready: 'Hay una nueva versión.',
  needed: 'Actualiza para abrir esta página.',
  sound: 'El sonido se detendrá.',
  update: 'Actualizar',
  close: 'Cerrar',
}
export const UPDATE_TEXT = { en: UPDATE_TEXT_EN, fr: UPDATE_TEXT_FR, es: UPDATE_TEXT_ES }
