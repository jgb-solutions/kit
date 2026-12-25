import { describe, expect, test } from 'bun:test'
import {
  chipKinds,
  highlightParts,
  MAX_KINDS,
  parseRecent,
  QUERY_MAX,
  RECENT_MAX,
  titleRoom,
  withoutRecent,
  withRecent,
} from './shell/rules'
import { createAllLoader, createListLoader, type ShellHit } from './shell/source'
import { closeDrawer, closeSearch, isDrawerOpen, leaveScreen, openDrawer, openSearch, searchState, setSearchQuery } from './shell/store'
import { SHELL_TEXT, shellText } from './shell/text'
import { LOCALES } from './i18n'

describe('recent searches', () => {
  test('parse keeps strings, drops blanks and bad JSON, caps the list', () => {
    expect(parseRecent(null)).toEqual([])
    expect(parseRecent('not json')).toEqual([])
    expect(parseRecent('{"a":1}')).toEqual([])
    expect(parseRecent(JSON.stringify(['jazz', '', '  ', 3, 'news']))).toEqual(['jazz', 'news'])
    expect(parseRecent(JSON.stringify(Array.from({ length: 20 }, (_, i) => `q${i}`)))).toHaveLength(RECENT_MAX)
    expect(parseRecent(JSON.stringify(['x'.repeat(500)]))[0]).toHaveLength(QUERY_MAX)
  })
  test('add puts it on top, once whatever the case, trimmed and capped', () => {
    expect(withRecent(['news', 'jazz'], '  Jazz ')).toEqual(['Jazz', 'news'])
    expect(withRecent(['news'], '   ')).toEqual(['news'])
    expect(withRecent([], 'x'.repeat(QUERY_MAX + 20))[0]).toHaveLength(QUERY_MAX)
    const full = Array.from({ length: RECENT_MAX }, (_, i) => `q${i}`)
    expect(withRecent(full, 'new')).toEqual(['new', ...full.slice(0, RECENT_MAX - 1)])
  })
  test('remove drops that one', () => {
    expect(withoutRecent(['a', 'b', 'c'], 'b')).toEqual(['a', 'c'])
  })
})

describe('highlightParts', () => {
  test('marks the first match, ignoring case and accents', () => {
    expect(highlightParts('Télé Monte-Carlo', 'tele')).toEqual([
      { text: 'Télé', match: true },
      { text: ' Monte-Carlo', match: false },
    ])
    expect(highlightParts('BBC News', 'news')).toEqual([
      { text: 'BBC ', match: false },
      { text: 'News', match: true },
    ])
  })
  test('no query or no match: the whole title, unmarked', () => {
    expect(highlightParts('France 24', '')).toEqual([{ text: 'France 24', match: false }])
    expect(highlightParts('France 24', 'jazz')).toEqual([{ text: 'France 24', match: false }])
  })
})

describe('titleRoom', () => {
  test('leaves room for the buttons, Back and the mark, never under 120', () => {
    expect(titleRoom(390)).toBe(390 - 16 - 112 - 12)
    expect(titleRoom(390, { back: true })).toBe(390 - 72 - 112 - 12)
    expect(titleRoom(390, { before: true })).toBe(390 - 16 - 112 - 12 - 40)
    expect(titleRoom(200, { back: true, before: true })).toBe(120)
  })
})

describe('chipKinds', () => {
  test('at most three kinds, each once, so four chips fit one row', () => {
    const kinds = [{ key: 'tv' }, { key: 'radio' }, { key: 'tv' }, { key: 'podcast' }, { key: 'music' }]
    expect(chipKinds(kinds).map((k) => k.key)).toEqual(['tv', 'radio', 'podcast'])
    expect(MAX_KINDS).toBe(3)
  })
})

describe('stores', () => {
  test('search opens on a screen and closes when another one shows', () => {
    openSearch('/tv', 'jazz')
    expect(searchState()).toEqual({ open: true, on: '/tv', seed: 'jazz', query: 'jazz' })
    leaveScreen('/tv')
    expect(searchState().open).toBe(true)
    leaveScreen('/search', { ignore: ['/search'] })
    expect(searchState().open).toBe(true)
    leaveScreen('/radio')
    expect(searchState()).toEqual({ open: false, on: null, seed: '', query: '' })
  })
  test('the settled query is kept for the header', () => {
    openSearch('/')
    setSearchQuery('news')
    expect(searchState().query).toBe('news')
    closeSearch()
  })
  test('the menu and search never stack', () => {
    openSearch('/')
    openDrawer()
    expect(isDrawerOpen()).toBe(true)
    expect(searchState().open).toBe(false)
    openSearch('/')
    expect(isDrawerOpen()).toBe(false)
    closeSearch()
    closeDrawer()
  })
})

describe('text', () => {
  test('every language has every word, and values land in the sentence', () => {
    const keys = Object.keys(SHELL_TEXT.en).sort()
    for (const locale of LOCALES) {
      const text = SHELL_TEXT[locale]
      expect(Object.keys(text).sort()).toEqual(keys)
      expect(text.searching('jazz')).toContain('jazz')
      expect(text.removeRecent('jazz')).toContain('jazz')
      expect(text.resultCount(7)).toContain('7')
      expect(text.openMenuFor('Ana')).toContain('Ana')
      expect(text.noResultsTitle('jazz')).toContain('jazz')
    }
    expect(shellText('de')).toBe(SHELL_TEXT.en)
    expect(shellText('fr').cancel).toBe('Annuler')
  })
})

const hit = (kind: string, id: string): ShellHit => ({ kind, id, title: id })
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('createAllLoader', () => {
  test('keeps the last answer while the next loads, and a newer query wins', async () => {
    const answers = new Map<string, (value: Record<string, ShellHit[]>) => void>()
    const loader = createAllLoader<string>((query) => new Promise((resolve) => answers.set(query, resolve)))
    loader.run('ne')
    expect(loader.get().isFetching).toBe(true)
    answers.get('ne')?.({ tv: [hit('tv', 'a')] })
    await tick()
    expect(loader.get()).toEqual({ value: { tv: [hit('tv', 'a')] }, isFetching: false, isError: false })
    loader.run('new')
    loader.run('news')
    expect(loader.get().value).toEqual({ tv: [hit('tv', 'a')] })
    answers.get('new')?.({ tv: [hit('tv', 'stale')] })
    answers.get('news')?.({ tv: [hit('tv', 'b')] })
    await tick()
    expect(loader.get().value).toEqual({ tv: [hit('tv', 'b')] })
    loader.run('')
    expect(loader.get().value).toBeUndefined()
  })
  test('a failure shows as an error; retry asks again', async () => {
    let calls = 0
    const loader = createAllLoader<string>(async () => {
      calls += 1
      if (calls === 1) throw new Error('down')
      return { tv: [hit('tv', 'a')] }
    })
    loader.run('x')
    await tick()
    expect(loader.get().isError).toBe(true)
    loader.retry()
    await tick()
    expect(loader.get()).toEqual({ value: { tv: [hit('tv', 'a')] }, isFetching: false, isError: false })
  })
  test('a failed query leaves no answer of the query before', async () => {
    const loader = createAllLoader<string>(async (query) => {
      if (query === 'france') throw new Error('down')
      return { tv: [hit('tv', query)] }
    })
    loader.run('bbc')
    await tick()
    loader.run('france')
    await tick()
    expect(loader.get()).toEqual({ value: undefined, isFetching: false, isError: true })
  })
  test('an aborted request never shows as an error', async () => {
    const loader = createAllLoader<string>(
      (_, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
    )
    loader.run('a')
    loader.run('b')
    await tick()
    expect(loader.get().isError).toBe(false)
  })
})

describe('createListLoader', () => {
  test('pages append, a new kind starts over, the end stops loading more', async () => {
    const calls: string[] = []
    const loader = createListLoader<string>(async (kind, query, page) => {
      calls.push(`${kind}:${query}:${page}`)
      return { hits: [hit(kind, `${query}${page}`)], nextPage: page < 2 ? page + 1 : null }
    })
    loader.start('tv', 'news')
    await tick()
    expect(loader.get().hits).toEqual([hit('tv', 'news1')])
    loader.loadMore()
    await tick()
    expect(loader.get().hits).toEqual([hit('tv', 'news1'), hit('tv', 'news2')])
    expect(loader.get().next).toBeNull()
    loader.loadMore()
    await tick()
    expect(calls).toEqual(['tv:news:1', 'tv:news:2'])
    loader.start('radio', 'news')
    expect(loader.get().hits).toBeUndefined()
    await tick()
    expect(loader.get().hits).toEqual([hit('radio', 'news1')])
    loader.start(null, 'news')
    expect(loader.get().hits).toBeUndefined()
  })
  test('a new query on the same kind keeps the list shown until it answers', async () => {
    let release: () => void = () => {}
    const loader = createListLoader<string>(async (kind, query, page) => {
      if (query === 'slow') await new Promise<void>((resolve) => (release = resolve))
      return { hits: [hit(kind, query)], nextPage: page < 3 ? page + 1 : null }
    })
    loader.start('tv', 'fast')
    await tick()
    loader.start('tv', 'slow')
    expect(loader.get().hits).toEqual([hit('tv', 'fast')])
    release()
    await tick()
    expect(loader.get().hits).toEqual([hit('tv', 'slow')])
  })
  test('a failed query leaves no rows and no next page of the query before; retry starts at page 1', async () => {
    let down = false
    const calls: string[] = []
    const loader = createListLoader<string>(async (kind, query, page) => {
      calls.push(`${query}:${page}`)
      if (down) throw new Error('down')
      return { hits: [hit(kind, `${query}${page}`)], nextPage: page + 1 }
    })
    loader.start('tv', 'bbc')
    await tick()
    loader.loadMore()
    await tick()
    down = true
    loader.start('tv', 'france')
    expect(loader.get().next).toBeNull()
    await tick()
    expect(loader.get()).toMatchObject({ hits: undefined, next: null, isError: true })
    down = false
    loader.loadMore()
    expect(calls).toEqual(['bbc:1', 'bbc:2', 'france:1'])
    loader.retry()
    await tick()
    expect(loader.get()).toMatchObject({ hits: [hit('tv', 'france1')], next: 2, isError: false })
    // A later page that fails keeps the rows, and retry asks for that page.
    down = true
    loader.loadMore()
    await tick()
    expect(loader.get()).toMatchObject({ hits: [hit('tv', 'france1')], next: 2, isError: true })
    down = false
    loader.retry()
    await tick()
    expect(loader.get().hits).toEqual([hit('tv', 'france1'), hit('tv', 'france2')])
  })
})
