import type { ReactNode, Ref } from 'react'
import type { RecentSearches, SearchAnswer, SearchText } from '../../search'

/** What the pop-up is about now, for the app's own lines above and below the suggestions. */
export type SearchMoment<Extra> = {
  query: string
  extra: Extra | undefined
  /** For a link of the app's own: remembers the search and closes the pop-up. */
  leave: () => void
}

export type SearchBoxHandle = { focus: () => void }

export type SearchBoxProps<Row, Extra = undefined> = {
  /** Asks for suggestions (kit/search's `load`): throw when there is no good answer. */
  load: (query: string, signal: AbortSignal) => Promise<SearchAnswer<Row, Extra>>
  /** The results page: also where the form goes without JavaScript. */
  action: string
  /** The address of a whole search, with the filter. */
  searchHref: (query: string, kind: string | null) => string
  /** The same for "See all", when it differs (without the page's other filters). */
  allHref?: ((query: string, kind: string | null) => string) | undefined
  /** A suggestion's page. */
  rowHref: (row: Row) => string
  /** Unique among the suggestions. */
  rowKey: (row: Row) => string
  /** What a screen reader says for it, when its text isn't enough. */
  rowLabel?: ((row: Row) => string | undefined) | undefined
  /** Opens an address without loading the page anew: the router's `navigate`. */
  go: (href: string) => void
  /** How a suggestion looks: a picture, a name, a line under it. */
  row: (row: Row) => ReactNode
  /** The filters after "All", which are also the groups' headings (`heading` for another one). One kind or none: no filters, no headings. */
  kinds?: readonly { kind: string; label: string; heading?: string | undefined }[] | undefined
  /** The filter an empty box starts with each time it opens: the page's own section, or null for "All". */
  startKind?: (() => string | null) | undefined
  /** An icon for each of them, and for `all`. A recent search shows its kind's too. */
  icon?: ((kind: string) => ReactNode) | undefined
  /** Before "Recent searches", and after "See all". None by default. */
  recentIcon?: ReactNode | undefined
  allIcon?: ReactNode | undefined
  /**
   * Runs with the pop-up's code, on first use (again if one of them couldn't be fetched); the pop-up waits for it. For the parts of a row that needn't be in
   * the page's first load (the README has an example).
   */
  prepare?: (() => Promise<unknown>) | undefined
  /** Above and below the suggestions. */
  before?: ((moment: SearchMoment<Extra>) => ReactNode) | undefined
  after?: ((moment: SearchMoment<Extra>) => ReactNode) | undefined
  /** Said by screen readers before "See all", for what `before` only shows. */
  announce?: ((extra: Extra) => string) | undefined
  /** "See all", when it says more than the query (a number of results). */
  allText?: ((query: string, extra: Extra | undefined) => string) | undefined
  /** The box's words: SEARCH_TEXT_EN, SEARCH_TEXT[language], or your own. */
  text: SearchText
  placeholder?: string | undefined
  /** The page's own query. */
  query?: string | undefined
  recent?: RecentSearches | undefined
  language?: string | undefined
  minLetters?: number | undefined
  pause?: number | undefined
  keepPrevious?: boolean | undefined
  answers?: Map<string, SearchAnswer<Row, Extra>> | undefined
  /** On the results page: no suggestions, and this is told what is typed. */
  onFollow?: ((query: string) => void) | undefined
  /** Hidden fields of the form (the page's other filters). */
  hidden?: Readonly<Record<string, string>> | undefined
  /** On the form, on its field, and on the magnifier. */
  className?: string | undefined
  inputClassName?: string | undefined
  iconClassName?: string | undefined
  /** After the field: a button. */
  children?: ReactNode
  /** `focus()` puts the cursor in the box, without scrolling the page to it. */
  ref?: Ref<SearchBoxHandle> | undefined
}
