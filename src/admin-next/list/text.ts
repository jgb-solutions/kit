/**
 * Every word a list page shows, in the kit's four languages. The resource's own words (its name,
 * its columns, its filters) come from the app.
 */
export type AdminListText = {
  /** The views' nav name for screen readers. */
  views: string
  /** The search field's name and placeholder ("Search users"). */
  search: (plural: string) => string
  filters: string
  sort: string
  /** The first option of a filter's menu ("Status"), then its values. */
  addFilter: (label: string) => string
  /** A removable chip's button name ("Remove filter Status: Active"). */
  removeFilter: (chip: string) => string
  clearAll: string
  /** Announced after a change and shown in the footer: "24 users", "about 31,500 users". */
  results: (count: string, plural: string, singular: string, exact: number) => string
  selected: (count: string) => string
  selectAll: (count: string, plural: string) => string
  allSelected: (count: string, plural: string) => string
  selectRow: (name: string) => string
  selectPage: string
  clearSelection: string
  /** Phones: the button that shows the checkboxes, and the one that hides them. */
  select: string
  done: string
  moreActions: string
  previousPage: string
  nextPage: string
  loading: string
  noResults: (plural: string) => string
  noResultsSearch: (search: string) => string
  noResultsHint: string
  clearFilters: string
  sortBy: (label: string, direction: string) => string
  dismiss: string
}

const plural = (exact: number, one: string, many: string) => (exact === 1 ? one : many)

export const adminListTextEn: AdminListText = {
  views: 'Views',
  search: (resources) => `Search ${resources}`,
  filters: 'Filters',
  sort: 'Sort',
  addFilter: (label) => label,
  removeFilter: (chip) => `Remove filter ${chip}`,
  clearAll: 'Clear all',
  results: (count, many, one, exact) => `${count} ${plural(exact, one, many)}`,
  selected: (count) => `${count} selected`,
  selectAll: (count, resources) => `Select all ${count} ${resources}`,
  allSelected: (count, resources) => `All ${count} ${resources} are selected.`,
  selectRow: (name) => `Select ${name}`,
  selectPage: 'Select all on this page',
  clearSelection: 'Clear selection',
  select: 'Select',
  done: 'Done',
  moreActions: 'More actions',
  previousPage: 'Previous page',
  nextPage: 'Next page',
  loading: 'Loading',
  noResults: (resources) => `No ${resources} found`,
  noResultsSearch: (search) => `Nothing matches “${search}”.`,
  noResultsHint: 'Try changing the filters or the search.',
  clearFilters: 'Clear filters',
  sortBy: (label, direction) => `${label}, ${direction}`,
  dismiss: 'Dismiss',
}

export const adminListTextFr: AdminListText = {
  views: 'Vues',
  search: (resources) => `Rechercher des ${resources}`,
  filters: 'Filtres',
  sort: 'Trier',
  addFilter: (label) => label,
  removeFilter: (chip) => `Retirer le filtre ${chip}`,
  clearAll: 'Tout effacer',
  results: (count, many, one, exact) => `${count} ${plural(exact, one, many)}`,
  selected: (count) => `${count} sélectionné(s)`,
  selectAll: (count, resources) => `Sélectionner les ${count} ${resources}`,
  allSelected: (count, resources) => `Les ${count} ${resources} sont sélectionnés.`,
  selectRow: (name) => `Sélectionner ${name}`,
  selectPage: 'Tout sélectionner sur cette page',
  clearSelection: 'Effacer la sélection',
  select: 'Sélectionner',
  done: 'Terminé',
  moreActions: 'Plus d’actions',
  previousPage: 'Page précédente',
  nextPage: 'Page suivante',
  loading: 'Chargement',
  noResults: (resources) => `Aucun résultat parmi les ${resources}`,
  noResultsSearch: (search) => `Rien ne correspond à « ${search} ».`,
  noResultsHint: 'Modifiez les filtres ou la recherche.',
  clearFilters: 'Effacer les filtres',
  sortBy: (label, direction) => `${label}, ${direction}`,
  dismiss: 'Fermer',
}

export const adminListTextEs: AdminListText = {
  views: 'Vistas',
  search: (resources) => `Buscar ${resources}`,
  filters: 'Filtros',
  sort: 'Ordenar',
  addFilter: (label) => label,
  removeFilter: (chip) => `Quitar el filtro ${chip}`,
  clearAll: 'Borrar todo',
  results: (count, many, one, exact) => `${count} ${plural(exact, one, many)}`,
  selected: (count) => `${count} seleccionados`,
  selectAll: (count, resources) => `Seleccionar los ${count} ${resources}`,
  allSelected: (count, resources) => `Los ${count} ${resources} están seleccionados.`,
  selectRow: (name) => `Seleccionar ${name}`,
  selectPage: 'Seleccionar todo en esta página',
  clearSelection: 'Borrar la selección',
  select: 'Seleccionar',
  done: 'Listo',
  moreActions: 'Más acciones',
  previousPage: 'Página anterior',
  nextPage: 'Página siguiente',
  loading: 'Cargando',
  noResults: (resources) => `No se encontraron ${resources}`,
  noResultsSearch: (search) => `Nada coincide con «${search}».`,
  noResultsHint: 'Cambie los filtros o la búsqueda.',
  clearFilters: 'Borrar los filtros',
  sortBy: (label, direction) => `${label}, ${direction}`,
  dismiss: 'Cerrar',
}

export const adminListTextHt: AdminListText = {
  views: 'Vi',
  search: (resources) => `Chèche ${resources}`,
  filters: 'Filt',
  sort: 'Klase',
  addFilter: (label) => label,
  removeFilter: (chip) => `Retire filt ${chip}`,
  clearAll: 'Efase tout',
  results: (count, many, one, exact) => `${count} ${plural(exact, one, many)}`,
  selected: (count) => `${count} chwazi`,
  selectAll: (count, resources) => `Chwazi tout ${count} ${resources} yo`,
  allSelected: (count, resources) => `Tout ${count} ${resources} yo chwazi.`,
  selectRow: (name) => `Chwazi ${name}`,
  selectPage: 'Chwazi tout sou paj sa a',
  clearSelection: 'Efase seleksyon an',
  select: 'Chwazi',
  done: 'Fini',
  moreActions: 'Plis aksyon',
  previousPage: 'Paj anvan',
  nextPage: 'Paj apre',
  loading: 'L ap chaje',
  noResults: (resources) => `Pa gen ${resources}`,
  noResultsSearch: (search) => `Anyen pa koresponn ak « ${search} ».`,
  noResultsHint: 'Chanje filt yo oswa rechèch la.',
  clearFilters: 'Efase filt yo',
  sortBy: (label, direction) => `${label}, ${direction}`,
  dismiss: 'Fèmen',
}
