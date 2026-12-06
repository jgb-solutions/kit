import type { Locale } from '../i18n'

/**
 * Every word kit/shell shows itself, in one typed object, in the kit's four languages. What names the
 * app's own content (the search field's placeholder, the chips' labels, the menu's rows) comes from
 * the app. Pass `shellText(locale)`, or change a few lines:
 *
 *   const text = { ...shellText('fr'), cancel: 'Fermer' }
 *
 * Words that hold a value are functions, so every language can place it where it needs.
 */
export type ShellText = {
  /** The search button's label, and the header title while search is open with nothing typed. */
  search: string
  /** The header title while search is open. */
  searching: (term: string) => string
  cancel: string
  /** The field's clear button. */
  clear: string
  /** The filter chips' group label (screen readers). */
  filters: string
  /** The first chip. */
  all: string
  recent: string
  clearRecent: string
  removeRecent: (query: string) => string
  /** Announced to screen readers once a search settles. */
  resultCount: (count: number) => string
  seeAll: string
  noResultsTitle: (query: string) => string
  noResultsBody: string
  errorTitle: string
  retry: string
  /** The menu's name (screen readers). */
  menu: string
  /** The account button when signed out. */
  openMenu: string
  /** The account button when signed in. */
  openMenuFor: (name: string) => string
  /** The dimmed backdrop behind the menu. */
  close: string
}

const en: ShellText = {
  search: 'Search',
  searching: (term) => `Searching “${term}”`,
  cancel: 'Cancel',
  clear: 'Clear the search',
  filters: 'Show results of one kind',
  all: 'All',
  recent: 'Recent searches',
  clearRecent: 'Clear all',
  removeRecent: (query) => `Remove ${query}`,
  resultCount: (count) => `Results: ${count}`,
  seeAll: 'See all',
  noResultsTitle: (query) => `Nothing found for “${query}”`,
  noResultsBody: 'Check the spelling, or try a shorter name.',
  errorTitle: 'Search isn’t answering',
  retry: 'Try again',
  menu: 'Menu',
  openMenu: 'Open menu',
  openMenuFor: (name) => `Account menu for ${name}`,
  close: 'Close',
}

const fr: ShellText = {
  search: 'Recherche',
  searching: (term) => `Recherche : « ${term} »`,
  cancel: 'Annuler',
  clear: 'Effacer la recherche',
  filters: 'Afficher un seul type de résultats',
  all: 'Tout',
  recent: 'Recherches récentes',
  clearRecent: 'Tout effacer',
  removeRecent: (query) => `Retirer ${query}`,
  resultCount: (count) => `Résultats : ${count}`,
  seeAll: 'Voir tout',
  noResultsTitle: (query) => `Aucun résultat pour « ${query} »`,
  noResultsBody: 'Vérifiez l’orthographe, ou essayez un nom plus court.',
  errorTitle: 'La recherche ne répond pas',
  retry: 'Réessayer',
  menu: 'Menu',
  openMenu: 'Ouvrir le menu',
  openMenuFor: (name) => `Menu du compte de ${name}`,
  close: 'Fermer',
}

const es: ShellText = {
  search: 'Buscar',
  searching: (term) => `Buscando «${term}»`,
  cancel: 'Cancelar',
  clear: 'Borrar la búsqueda',
  filters: 'Mostrar un solo tipo de resultados',
  all: 'Todo',
  recent: 'Búsquedas recientes',
  clearRecent: 'Borrar todo',
  removeRecent: (query) => `Quitar ${query}`,
  resultCount: (count) => `Resultados: ${count}`,
  seeAll: 'Ver todo',
  noResultsTitle: (query) => `No se encontró nada para «${query}»`,
  noResultsBody: 'Revisa la ortografía o prueba con un nombre más corto.',
  errorTitle: 'La búsqueda no responde',
  retry: 'Reintentar',
  menu: 'Menú',
  openMenu: 'Abrir el menú',
  openMenuFor: (name) => `Menú de la cuenta de ${name}`,
  close: 'Cerrar',
}

const ht: ShellText = {
  search: 'Chèche',
  searching: (term) => `Ap chèche “${term}”`,
  cancel: 'Anile',
  clear: 'Efase rechèch la',
  filters: 'Montre yon sèl kalite rezilta',
  all: 'Tout',
  recent: 'Dènye rechèch yo',
  clearRecent: 'Efase tout',
  removeRecent: (query) => `Retire ${query}`,
  resultCount: (count) => `Rezilta: ${count}`,
  seeAll: 'Wè tout',
  noResultsTitle: (query) => `Nou pa jwenn anyen pou “${query}”`,
  noResultsBody: 'Tcheke jan ou ekri l, oswa eseye yon non ki pi kout.',
  errorTitle: 'Rechèch la pa reponn',
  retry: 'Eseye ankò',
  menu: 'Meni',
  openMenu: 'Louvri meni an',
  openMenuFor: (name) => `Meni kont ${name}`,
  close: 'Fèmen',
}

export const SHELL_TEXT: Record<Locale, ShellText> = { en, fr, es, ht }

/** The shell's words in `locale` (English for any other value). */
export const shellText = (locale: string): ShellText => SHELL_TEXT[locale as Locale] ?? en
