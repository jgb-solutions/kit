/**
 * The searches the field sent that the address hasn't answered yet. The address often changes once the page's data is there, while the
 * person types on: an answer to one of these is no reason to change the field. Anything else, such as Back or a link, is.
 */
export function createSentSearches(now: () => number = Date.now) {
  let sent: { search: string; at: number }[] = []
  // An address that skips one (two quick changes in one) never answers it. After this long, that search is somebody's Back.
  const waiting = () => (sent = sent.filter((one) => now() - one.at < 30_000))
  return {
    /** The list was asked for this search. */
    add(search: string): void {
      sent.push({ search, at: now() })
    },
    /** The search the list has, or gets next. */
    next: (shown: string): string => waiting().at(-1)?.search ?? shown,
    /** The address has this search now: true when the field asked for it. The ones before it won't be answered any more. */
    answered(search: string): boolean {
      const at = waiting().findIndex((one) => one.search === search)
      sent = at < 0 ? [] : sent.slice(at + 1)
      return at >= 0
    },
  }
}
