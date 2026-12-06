import type { ComponentProps, ReactNode } from 'react'
import { renderSlot, type RenderProp } from './render'

/**
 * Where `query`'s words occur in `text`, ignoring case and accents ("cafe" finds "Café"), as
 * `[start, end)` pairs in order, merged where they touch. Words of one character are skipped: they
 * would light up half the text.
 */
export function matchRanges(text: string, query: string): [number, number][] {
  // One comparable character per original character, so a position here is a position in `text`.
  const fold = (value: string) =>
    Array.from(value, (char) => {
      const base = char
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLocaleLowerCase()
      return base.length === char.length ? base : char.toLocaleLowerCase()
    }).join('')
  const haystack = fold(text)
  if (haystack.length !== text.length) return []
  const words = [
    ...new Set(
      fold(query)
        .split(/\s+/)
        .filter((word) => word.length > 1),
    ),
  ]
  const ranges: [number, number][] = []
  for (const word of words) {
    for (let at = haystack.indexOf(word); at !== -1; at = haystack.indexOf(word, at + word.length)) ranges.push([at, at + word.length])
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const merged: [number, number][] = []
  for (const range of ranges) {
    const last = merged[merged.length - 1]
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
    else merged.push([...range])
  }
  return merged
}

export type HighlightProps = {
  /** The text to show. */
  text: string
  /** What was searched: its words are marked where they occur. */
  query: string
}
/**
 * Text with the searched words marked (`<mark>`), so a result shows why it matched. The text is
 * written as text: nothing in it or in the query is ever read as HTML.
 */
export function Highlight({ text, query }: HighlightProps): ReactNode {
  const ranges = matchRanges(text, query)
  if (ranges.length === 0) return text
  const parts: ReactNode[] = []
  let from = 0
  for (const [start, end] of ranges) {
    if (start > from) parts.push(text.slice(from, start))
    parts.push(
      <mark key={start} data-slot="highlight">
        {text.slice(start, end)}
      </mark>,
    )
    from = end
  }
  if (from < text.length) parts.push(text.slice(from))
  return parts
}

/**
 * A search results page, top to bottom: the answer first (TopResult), then each kind of result as a
 * ResultGroup, in the order people want on that site. Compose it; ads go between groups, never
 * before the third result (`adsAfterContent({ before: 3, content: '[data-slot="result-item"]' })`).
 */
export function Results(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="results" />
}

export type TopResultProps = Omit<ComponentProps<'article'>, 'title'> & {
  /** The small word above it: "Top result", in the page's language. */
  label: string
  /** Its picture: a `Poster` or an `Avatar`. */
  media?: ReactNode
  /** What it is: "Radio station", "Film · 2021". */
  kind?: ReactNode
  /** Its name, as a link: `<a href="…">Dune</a>` or your router's link. The whole block follows it. */
  title: ReactNode
  /** One or two lines about it. */
  description?: ReactNode
  /** Its main buttons (play, save). They stay their own targets above the block's link. */
  actions?: ReactNode
}
/** The best match, first and large: the page answers before it lists. */
export function TopResult({ label, media, kind, title, description, actions, ...props }: TopResultProps) {
  return (
    <article {...props} data-slot="top-result">
      {media ? <div data-slot="top-result-media">{media}</div> : null}
      <div data-slot="top-result-text">
        <p data-slot="top-result-label">{label}</p>
        <h2 data-slot="top-result-title">{title}</h2>
        {kind ? <p data-slot="top-result-kind">{kind}</p> : null}
        {description ? <p data-slot="top-result-description">{description}</p> : null}
        {actions ? <div data-slot="top-result-actions">{actions}</div> : null}
      </div>
    </article>
  )
}

export type ResultGroupProps = Omit<ComponentProps<'section'>, 'title'> & {
  /** The kind's name: "Songs", "Radio stations". An `<h2>`. */
  title: ReactNode
  /** How many matched, already written for the page's language ("12 matches"). Leave it out when the number is a cap, not a count. */
  count?: ReactNode
  /** The link to every result of this kind: `<a href="…">See all</a>`. */
  more?: ReactNode
}
/** One kind of result: its heading, its count and "See all", then a ResultList. */
export function ResultGroup({ title, count, more, children, ...props }: ResultGroupProps) {
  return (
    <section {...props} data-slot="result-group">
      <div data-slot="result-group-header">
        <div data-slot="result-group-heading">
          <h2 data-slot="result-group-title">{title}</h2>
          {count ? <p data-slot="result-group-count">{count}</p> : null}
        </div>
        {more ? <div data-slot="result-group-more">{more}</div> : null}
      </div>
      {children}
    </section>
  )
}

export type ResultListProps = ComponentProps<'ul'> & {
  /** `rows`: one per line on a phone, two side by side on a wide screen. `grid`: cards, as many as fit. */
  layout?: 'rows' | 'grid'
}
/** The results of one kind. A real list, using the full width on a wide screen. */
export function ResultList({ layout = 'rows', ...props }: ResultListProps) {
  return <ul {...props} data-slot="result-list" data-layout={layout} />
}

export type ResultItemProps = Omit<ComponentProps<'li'>, 'title'> & {
  /** Its picture: a `Poster` or an `Avatar` (pass `decorative`: the name is right next to it). */
  media?: ReactNode
  /** Its name, as a link. The whole row follows it. */
  title: ReactNode
  /** What it is or who made it. */
  subtitle?: ReactNode
  /** Why it matched, when the name alone doesn't show it: the line that holds the searched words, through `Highlight`. */
  match?: ReactNode
  /** Its buttons (play, save): their own targets, above the row's link. */
  actions?: ReactNode
}
/** One result: a row that is one link, with its picture, name, a line under it and its buttons. */
export function ResultItem({ media, title, subtitle, match, actions, ...props }: ResultItemProps) {
  return (
    <li {...props} data-slot="result-item">
      {media ? <div data-slot="result-item-media">{media}</div> : null}
      <div data-slot="result-item-text">
        <h3 data-slot="result-item-title">{title}</h3>
        {subtitle ? <p data-slot="result-item-subtitle">{subtitle}</p> : null}
        {match ? <p data-slot="result-item-match">{match}</p> : null}
      </div>
      {actions ? <div data-slot="result-item-actions">{actions}</div> : null}
    </li>
  )
}

/** The link of a TopResult or a ResultItem: its touch area covers the whole block. */
export function ResultLink({ render, ...props }: ComponentProps<'a'> & { render?: RenderProp }) {
  return renderSlot(render, 'a', { ...props, 'data-slot': 'result-link' })
}
