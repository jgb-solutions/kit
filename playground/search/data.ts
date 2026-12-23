import type { SearchAnswer } from '../../src/search'

/** Invented names only: this repository is public. */
export type Item = { kind: 'artist' | 'song' | 'album'; id: string; name: string; note: string }

const ITEMS: Item[] = [
  { kind: 'artist', id: 'mara-lune', name: 'Mara Lune', note: 'Singer' },
  { kind: 'artist', id: 'marlow-tide', name: 'Marlow Tide', note: 'Band' },
  { kind: 'artist', id: 'the-marigolds', name: 'The Marigolds', note: 'Band' },
  { kind: 'song', id: 'marble-sky', name: 'Marble Sky', note: 'Mara Lune' },
  { kind: 'song', id: 'march-of-lanterns', name: 'March of Lanterns', note: 'Marlow Tide' },
  { kind: 'song', id: 'marina', name: 'Marina', note: 'The Marigolds' },
  {
    kind: 'song',
    id: 'margins',
    name: 'Margins of a Very Long Night That Never Quite Seems to Want to End',
    note: 'Mara Lune, Marlow Tide',
  },
  { kind: 'song', id: 'mars-hotel', name: 'Mars Hotel', note: 'Juno Park' },
  { kind: 'album', id: 'maritime', name: 'Maritime', note: 'Marlow Tide, 2024' },
  { kind: 'album', id: 'market-day', name: 'Market Day', note: 'The Marigolds, 2021' },
]

export type Extra = { total: number }

/** What an app's own address would answer. `slow…` takes a while, `fail…` fails, `solo…` finds one kind. */
export async function answer(query: string): Promise<SearchAnswer<Item, Extra> | null> {
  const typed = query.toLowerCase()
  await Bun.sleep(typed.startsWith('slow') ? 800 : 20)
  if (typed.startsWith('fail')) return null
  const word = typed.replace(/^(slow|solo)\s*/, '') || 'mar'
  const found = ITEMS.filter((item) => item.name.toLowerCase().includes(word) && (!typed.startsWith('solo') || item.kind === 'artist'))
  const kinds = [...new Set(['song', 'artist', 'album'] as const)]
  return {
    groups: kinds.map((kind) => ({ kind, rows: found.filter((item) => item.kind === kind).slice(0, 5) })),
    extra: { total: found.length * 12 },
  }
}
