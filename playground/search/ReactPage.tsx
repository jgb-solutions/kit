import { useState, type ReactNode } from 'react'
import { recentSearches, SEARCH_TEXT } from '../../src/search'
import { SearchBox } from '../../src/search/react'
import type { Extra, Item } from './data'

export type PageProps = { language: 'en' | 'fr' | 'es'; query: string; plain: boolean; follow: boolean }

const recent = recentSearches({ key: 'playground:recent-react', kinds: ['artist', 'song', 'album'] })
const NAMES = {
  en: { artist: 'Artists', song: 'Songs', album: 'Albums' },
  fr: { artist: 'Artistes', song: 'Titres', album: 'Albums' },
  es: { artist: 'Artistas', song: 'Canciones', album: 'Álbumes' },
}
const PLACEHOLDER = { en: 'Artists, songs, albums', fr: 'Artistes, titres, albums', es: 'Artistas, canciones, álbumes' }
const DRAWINGS: Record<string, ReactNode> = {
  artist: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </>
  ),
  song: (
    <>
      <path d="M9 18V5l11-2v13" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="17.5" cy="16" r="2.5" />
    </>
  ),
  album: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
}

async function load(typed: string, signal: AbortSignal) {
  const response = await fetch(`/api/suggest?${new URLSearchParams({ q: typed })}`, { signal })
  if (!response.ok) throw new Error(`suggest answered ${response.status}`)
  return (await response.json()) as { groups: { kind: string; rows: Item[] }[]; extra: Extra }
}

/** The playground's /search-react page: Page.svelte, in React. */
export function ReactPage({ language, query, plain, follow }: PageProps) {
  const [went, setWent] = useState('')
  const [followed, setFollowed] = useState<string[]>([])
  return (
    <main className="demo-page">
      <header className="demo-search-top">
        <strong>Tidepool Radio</strong>
        <SearchBox
          load={load}
          action="/search-react"
          searchHref={(typed, kind) => `/search?${new URLSearchParams({ q: typed, ...(kind ? { type: kind } : {}) })}`}
          rowHref={(item) => `/${item.kind}/${item.id}`}
          rowKey={(item) => item.id}
          go={setWent}
          kinds={
            plain
              ? []
              : (['artist', 'song', 'album'] as const).map((kind) => ({
                  kind,
                  label: NAMES[language][kind],
                  ...(kind === 'album' ? { heading: `${NAMES[language][kind]} & EPs` } : {}),
                }))
          }
          icon={(kind) => (
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {DRAWINGS[kind] ?? <path d="M4 6h16M4 12h16M4 18h10" />}
            </svg>
          )}
          recentIcon={
            plain ? undefined : (
              <svg data-testid="recent-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0" />
              </svg>
            )
          }
          allIcon={
            plain ? undefined : (
              <svg data-testid="all-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            )
          }
          text={SEARCH_TEXT[language]}
          query={query}
          recent={recent}
          language={language}
          placeholder={plain ? undefined : PLACEHOLDER[language]}
          allText={plain ? (typed, extra) => `See all ${extra?.total ?? 0} results for “${typed}”` : undefined}
          onFollow={follow ? (typed) => setFollowed((told) => [...told, typed]) : undefined}
          row={(item) => (
            <>
              <span className="demo-search-picture" data-kind={item.kind} aria-hidden="true">
                {item.name[0]}
              </span>
              <span className="demo-search-text">
                <b>{item.name}</b>
                <small>{item.note}</small>
              </span>
            </>
          )}
        />
      </header>
      <h1>Search box</h1>
      <p>
        Type “mar”. The last address it opened: <output data-testid="went">{went || 'none'}</output>
      </p>
      {follow && (
        <p>
          Told while typing: <output data-testid="followed">{JSON.stringify(followed)}</output>
        </p>
      )}
    </main>
  )
}
