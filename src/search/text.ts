/** The search box's own words. An app passes its own `SearchText` for another language, or to say something its way. */
export type SearchText = {
  label: string
  placeholder: string
  recent: string
  clear: string
  remove: (query: string) => string
  suggestions: string
  /** The group of filters. */
  show: string
  all: string
  searching: string
  unavailable: string
  none: (query: string) => string
  /** Nothing of the chosen kind, though there are others. */
  noneOfKind: string
  seeAll: (query: string) => string
}

export const SEARCH_TEXT: Readonly<Record<'en' | 'fr' | 'es', SearchText>> = {
  en: {
    label: 'Search',
    placeholder: 'Search',
    recent: 'Recent searches',
    clear: 'Clear all',
    remove: (query) => `Remove “${query}”`,
    suggestions: 'Suggestions',
    show: 'Show',
    all: 'All',
    searching: 'Searching…',
    unavailable: 'Suggestions aren’t available right now. Press Enter to search.',
    none: (query) => `Nothing found for “${query}”.`,
    noneOfKind: 'Nothing of this kind. Choose “All” to see the others.',
    seeAll: (query) => `See all results for “${query}”`,
  },
  fr: {
    label: 'Rechercher',
    placeholder: 'Rechercher',
    recent: 'Recherches récentes',
    clear: 'Tout effacer',
    remove: (query) => `Retirer « ${query} »`,
    suggestions: 'Suggestions',
    show: 'Afficher',
    all: 'Tout',
    searching: 'Recherche en cours…',
    unavailable: 'Les suggestions ne sont pas disponibles pour le moment. Appuyez sur Entrée pour lancer la recherche.',
    none: (query) => `Aucun résultat pour « ${query} ».`,
    noneOfKind: 'Rien de ce type. Choisissez « Tout » pour voir le reste.',
    seeAll: (query) => `Voir tous les résultats pour « ${query} »`,
  },
  es: {
    label: 'Buscar',
    placeholder: 'Buscar',
    recent: 'Búsquedas recientes',
    clear: 'Borrar todo',
    remove: (query) => `Quitar «${query}»`,
    suggestions: 'Sugerencias',
    show: 'Mostrar',
    all: 'Todo',
    searching: 'Buscando…',
    unavailable: 'Las sugerencias no están disponibles en este momento. Pulse Intro para buscar.',
    none: (query) => `No hay resultados para «${query}».`,
    noneOfKind: 'Nada de este tipo. Elija «Todo» para ver el resto.',
    seeAll: (query) => `Ver todos los resultados de «${query}»`,
  },
}
