/**
 * kit/search: the search box every site shares, without its drawing. No dependency and no framework: kit/search's
 * components, or an app's own markup, draw `state` and call the actions.
 */
export * from './search/box'
export { recentSearches, type RecentSearch, type RecentSearches, type RecentSearchesOptions } from './search/recent'
export * from './search/text'
