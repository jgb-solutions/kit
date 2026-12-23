import { afterEach, describe, expect, test } from 'bun:test'
import { recentSearches, SEARCH_TEXT, searchBox, type SearchAnswer, type SearchBoxOptions } from './search'

type Row = { id: string }
const PAUSE = 5
const rest = (ms = PAUSE * 4) => new Promise((resolve) => setTimeout(resolve, ms))
const answer = (...groups: [kind: string, ...ids: string[]][]): SearchAnswer<Row> => ({
  groups: groups.map(([kind, ...ids]) => ({ kind, rows: ids.map((id) => ({ id })) })),
})
const key = (name: string, more: object = {}) => ({ key: name, code: name, altKey: false, ctrlKey: false, metaKey: false, ...more })
const alt = (digit: number) => key('¡', { code: `Digit${digit}`, altKey: true })

function setup(options: Partial<SearchBoxOptions<Row>> = {}) {
  const asked: string[] = []
  const went: string[] = []
  const defaults: SearchBoxOptions<Row> = {
    load: async (query) => {
      asked.push(query)
      return answer(['song', 'halo', 'hello'], ['artist', 'adele'])
    },
    onOpen: (row, query) => went.push(`open ${row.id} (${query})`),
    onSearch: (query, kind) => went.push(`search ${query}${kind ? ` in ${kind}` : ''}`),
    kinds: ['artist', 'song', 'album'],
    pause: PAUSE,
  }
  // Not a spread: getters stay getters.
  const box = searchBox<Row>(Object.defineProperties(defaults, Object.getOwnPropertyDescriptors(options)))
  return { box, asked, went, ids: () => box.state().groups.flatMap((group) => group.rows.map((row) => row.id)) }
}

/** A browser's storage and its events, for the recent searches. */
function browser(stored?: string, blocked = false) {
  const values = new Map(stored === undefined ? [] : [['app:recent', stored]])
  const target = new EventTarget()
  const refuse = () => {
    throw new Error('blocked')
  }
  Object.assign(globalThis, {
    window: target,
    localStorage: {
      getItem: blocked ? refuse : (name: string) => values.get(name) ?? null,
      setItem: blocked ? refuse : (name: string, value: string) => values.set(name, value),
    },
  })
  return {
    values,
    elsewhere(value: string | null) {
      if (value === null) values.clear()
      else values.set('app:recent', value)
      target.dispatchEvent(Object.assign(new Event('storage'), { key: value === null ? null : 'app:recent' }))
    },
  }
}
afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window')
  Reflect.deleteProperty(globalThis, 'localStorage')
})

describe('the filter it starts with', () => {
  test('the page’s section, each time an empty box opens; a choice stays while there is text', () => {
    let section: string | null = 'song'
    const { box } = setup({ startKind: () => section })
    expect(box.state().kind).toBeNull()
    box.open()
    expect(box.state().kind).toBe('song')
    box.choose('album')
    box.type('hal')
    box.close()
    box.open()
    expect(box.state().kind).toBe('album')
    box.type('')
    box.close()
    section = null
    box.open()
    expect(box.state().kind).toBeNull()
    box.close()
    // Typing opens it too
    section = 'artist'
    box.type('hal')
    expect(box.state().kind).toBe('artist')
    box.type('')
    box.close()
    section = 'nothing we have'
    box.open()
    expect(box.state().kind).toBeNull()
  })
})

describe('typing', () => {
  test('asks once typing rests, from two letters on', async () => {
    const { box, asked, ids } = setup()
    box.open()
    box.type('h')
    await rest()
    expect(box.state().panel).toBeNull()
    box.type('ha')
    box.type('hal')
    box.type('  halo ')
    await rest()
    expect(asked).toEqual(['halo'])
    expect(box.state()).toMatchObject({ panel: 'suggestions', status: 'done', found: true, query: 'halo', text: '  halo ' })
    expect(ids()).toEqual(['halo', 'hello', 'adele'])
  })

  test('a slower, older answer is dropped, and its request cancelled', async () => {
    const signals: AbortSignal[] = []
    const { box, ids } = setup({
      load: async (query, signal) => {
        signals.push(signal)
        await rest(query === 'slow' ? 60 : 1)
        return answer(['song', query])
      },
    })
    box.type('slow')
    await rest(20)
    box.type('fast')
    await rest(100)
    expect(ids()).toEqual(['fast'])
    expect(signals.map((signal) => signal.aborted)).toEqual([true, false])
  })

  test('an answer is remembered, per language, unless it says not to be', async () => {
    const answers = new Map<string, SearchAnswer<Row>>()
    const { box, asked } = setup({ answers, language: 'en' })
    for (const text of ['halo', 'hal', 'Halo']) {
      box.type(text)
      await rest()
    }
    expect(asked).toEqual(['halo', 'hal'])
    const french = setup({ answers, language: 'fr' })
    french.box.type('halo')
    await rest()
    expect(french.asked).toEqual(['halo'])

    let times = 0
    const limited = setup({ load: async () => ({ ...answer(['song', String(++times)]), keep: false }) })
    for (const text of ['halo', 'hal', 'halo']) {
      limited.box.type(text)
      await rest()
    }
    expect(times).toBe(3)
  })

  test('remembers a hundred answers, not more', async () => {
    const answers = new Map<string, SearchAnswer<Row>>()
    const { box } = setup({ answers, pause: 0 })
    for (let i = 0; i < 103; i++) {
      box.type(`query ${i}`)
      await rest(2)
    }
    expect(answers.size).toBe(100)
    expect(answers.has(' query 0')).toBe(false)
    expect(answers.has(' query 102')).toBe(true)
  })

  test('a failure says so, Enter still searches, and the next letter asks again', async () => {
    let down = true
    const { box, went } = setup({
      load: async () => {
        if (down) throw new Error('503')
        return answer(['song', 'halo'])
      },
    })
    box.type('halo')
    await rest()
    expect(box.state()).toMatchObject({ status: 'error', panel: 'suggestions', found: false })
    down = false
    box.type('halo!')
    await rest()
    expect(box.state().status).toBe('done')
    box.submit()
    expect(went).toEqual(['search halo!'])
  })

  test('shows the last suggestions until the next arrive, or none', async () => {
    for (const keepPrevious of [true, false]) {
      const { box, ids } = setup({ keepPrevious })
      box.type('halo')
      await rest()
      box.type('hal')
      expect(ids().length > 0).toBe(keepPrevious)
      box.stop()
    }
  })
})

describe('keys', () => {
  async function opened(options: Partial<SearchBoxOptions<Row>> = {}) {
    const all = setup(options)
    all.box.type('ha')
    await rest()
    return all
  }

  test('the arrows walk through every group and around; Enter opens', async () => {
    const { box, went } = await opened()
    expect(box.key(key('ArrowUp'))).toBe(true)
    expect(box.state().active).toBe(2)
    expect(box.key(key('ArrowDown'))).toBe(true)
    expect(box.state().active).toBe(0)
    box.key(key('ArrowDown'))
    expect(box.key(key('Enter'))).toBe(true)
    expect(went).toEqual(['open hello (ha)'])
    expect(box.state()).toMatchObject({ panel: null, active: -1 })
  })

  test('Enter with nothing highlighted is the form’s, and searches with the filter', async () => {
    const { box, went } = await opened()
    expect(box.key(key('Enter'))).toBe(false)
    box.choose('artist')
    box.submit()
    expect(went).toEqual(['search ha in artist'])
  })

  test('Alt+1 to 4 choose the filter, by the key’s place', async () => {
    const { box, ids } = await opened()
    expect(box.key(alt(2))).toBe(true)
    expect(box.state().kind).toBe('artist')
    expect(ids()).toEqual(['adele'])
    box.key(alt(4))
    expect(box.state()).toMatchObject({ kind: 'album', groups: [], found: true })
    expect(box.key(alt(5))).toBe(false)
    expect(box.key({ ...alt(3), ctrlKey: true })).toBe(false)
    box.key(alt(1))
    expect(box.state().kind).toBeNull()
    // Left and right stay the text's.
    expect(box.key(key('ArrowLeft'))).toBe(false)
  })

  test('no filters: Alt and a digit are the visitor’s', async () => {
    const { box } = await opened({ kinds: [] })
    expect(box.key(alt(1))).toBe(false)
  })

  test('Escape closes and keeps the text; the arrow opens again', async () => {
    const { box } = await opened()
    expect(box.key(key('Escape'))).toBe(true)
    expect(box.state()).toMatchObject({ panel: null, text: 'ha' })
    expect(box.key(key('Escape'))).toBe(false)
    expect(box.key(key('ArrowDown'))).toBe(true)
    expect(box.state()).toMatchObject({ panel: 'suggestions', active: -1 })
  })

  test('while the keyboard composes a word, its keys are left alone', async () => {
    const { box, went } = await opened()
    box.highlight(0)
    expect(box.key(key('Enter', { isComposing: true }))).toBe(false)
    expect(went).toEqual([])
  })

  test('a highlighted row that the next answer doesn’t have is let go', async () => {
    const { box, went } = setup({ load: async (query) => (query === 'ha' ? answer(['song', 'a', 'b']) : answer(['song', 'c'])) })
    box.type('ha')
    await rest()
    box.type('hal')
    box.highlight(1)
    await rest()
    expect(box.state().active).toBe(-1)
    box.pick(7)
    expect(went).toEqual([])
  })
})

describe('recent searches', () => {
  test('an empty box lists them; one opens the same search again, with its filter', async () => {
    browser('["adele",{"q":"halo","type":"song"}]')
    const recent = recentSearches({ key: 'app:recent' })
    const { box, went } = setup({ recent })
    expect(recent.list()).toEqual([])
    box.open()
    expect(box.state()).toMatchObject({ panel: 'recent', recent: [{ query: 'adele' }, { query: 'halo', kind: 'song' }] })
    box.key(key('ArrowUp'))
    box.key(key('Enter'))
    expect(went).toEqual(['search halo in song'])
    expect(box.state()).toMatchObject({ text: 'halo', kind: 'song', panel: null })
    expect(recent.list()).toEqual([{ query: 'halo', kind: 'song' }, { query: 'adele' }])
  })

  test('kept when a search is made or a suggestion opened, never at each letter', async () => {
    const { values } = browser()
    const { box } = setup({ recent: recentSearches({ key: 'app:recent' }) })
    box.type('halo')
    await rest()
    expect(values.size).toBe(0)
    box.pick(0)
    expect(values.get('app:recent')).toBe('["halo"]')
    box.type('')
    box.submit()
    expect(values.get('app:recent')).toBe('["halo"]')
  })

  test('newest first, once each, eight at most; one or all removed', () => {
    const { values } = browser()
    const recent = recentSearches({ key: 'app:recent' })
    for (let i = 1; i <= 10; i++) recent.add(`query ${i}`)
    recent.add('  QUERY 9 ')
    recent.add('x')
    recent.add('y'.repeat(101))
    expect(recent.list().map((item) => item.query)).toEqual([
      'QUERY 9',
      'query 10',
      'query 8',
      'query 7',
      'query 6',
      'query 5',
      'query 4',
      'query 3',
    ])
    const { box } = setup({ recent })
    box.open()
    box.removeRecent('query 10')
    expect(box.state().recent).toHaveLength(7)
    expect(box.key(key('Delete'))).toBe(false)
    box.key(key('ArrowDown'))
    expect(box.key(key('Delete'))).toBe(true)
    expect(box.state()).toMatchObject({ active: -1 })
    expect(recent.list()[0]).toEqual({ query: 'query 8' })
    // A Mac's delete key: on one the arrows highlighted, in an empty box
    expect(box.key(key('Backspace'))).toBe(false)
    box.highlight(0)
    expect(box.key(key('Backspace'))).toBe(false)
    box.key(key('ArrowDown'))
    expect(box.key(key('Backspace'))).toBe(true)
    expect(box.key(key('Backspace'))).toBe(false)
    box.type(' ')
    box.key(key('ArrowDown'))
    expect(box.state()).toMatchObject({ panel: 'recent', active: 0 })
    expect(box.key(key('Backspace'))).toBe(false)
    expect(box.state().recent).toHaveLength(5)
    box.clearRecent()
    expect(box.state()).toMatchObject({ recent: [], panel: null })
    expect(values.get('app:recent')).toBe('[]')
  })

  test('what is stored is checked', () => {
    browser(JSON.stringify(['ok', 3, null, '', { q: 'typed', type: 'gone' }, { q: 4 }, 'z'.repeat(101), { type: 'song' }]))
    const recent = recentSearches({ key: 'app:recent', kinds: ['song'] })
    recent.start()
    expect(recent.list()).toEqual([{ query: 'ok' }, { query: 'typed' }])
    for (const broken of ['{', '{"a":1}', 'null']) {
      browser(broken)
      const other = recentSearches({ key: 'app:recent' })
      other.start()
      expect(other.list()).toEqual([])
    }
  })

  test('another tab’s changes show here; blocked storage only shortens their life', () => {
    const tabs = browser('["one"]')
    const recent = recentSearches({ key: 'app:recent' })
    const { box } = setup({ recent })
    let drawn = 0
    const leave = box.subscribe(() => drawn++)
    box.open()
    tabs.elsewhere('["two","one"]')
    expect(box.state().recent).toHaveLength(2)
    tabs.elsewhere(null)
    expect(box.state().recent).toHaveLength(0)
    const before = drawn
    leave()
    tabs.elsewhere('["three"]')
    expect(drawn).toBe(before)

    browser(undefined, true)
    const blocked = recentSearches({ key: 'app:recent' })
    blocked.add('halo')
    expect(blocked.list()).toEqual([{ query: 'halo' }])
  })

  test('on a server: empty, and nothing breaks', () => {
    const recent = recentSearches({ key: 'app:recent' })
    recent.start()
    expect(recent.list()).toEqual([])
  })
})

describe('the page around it', () => {
  test('text that came with the page is asked for when the box is used', async () => {
    const { box, asked } = setup()
    box.setText('halo')
    await rest()
    expect(asked).toEqual([])
    expect(box.state().panel).toBeNull()
    box.open()
    await rest()
    expect(asked).toEqual(['halo'])
    expect(box.state().panel).toBe('suggestions')
  })

  test('a search made while suggestions are on their way ends them', async () => {
    const { box, asked, went } = setup()
    box.type('halo')
    box.submit()
    await rest()
    expect(asked).toEqual([])
    expect(went).toEqual(['search halo'])
    expect(box.state().panel).toBeNull()
  })

  test('on the results page: no suggestions, the page follows what is typed', async () => {
    const followed: string[] = []
    const { box, asked, went } = setup({ onFollow: (query) => followed.push(query), followPause: PAUSE })
    box.setText('adele')
    box.type('h')
    await rest()
    box.type('halo')
    await rest()
    box.type('')
    await rest()
    box.type('halo')
    box.submit()
    await rest()
    expect(followed).toEqual(['halo', '', 'halo'])
    expect(asked).toEqual([])
    expect(went).toEqual([])
    // The address the box itself caused isn't news.
    box.type('halo w')
    box.setText('halo')
    expect(box.state().text).toBe('halo w')
  })

  test('the state is the same object until something changes', () => {
    const { box } = setup()
    const before = box.state()
    box.highlight(-1)
    expect(box.state()).toBe(before)
    box.open()
    expect(box.state()).not.toBe(before)
  })
})

describe('what an attacker or bad data could do', () => {
  test('a search stored twice is listed once', () => {
    browser(JSON.stringify(['ab', ' ab ', 'AB', { q: 'ab', type: 'song' }, 'cd']))
    const recent = recentSearches({ key: 'app:recent' })
    recent.start()
    expect(recent.list()).toEqual([{ query: 'ab' }, { query: 'cd' }])
  })

  test('an answer of the wrong shape is a failure, and is asked for again', async () => {
    for (const wrong of [{}, { groups: null }, { groups: [{ kind: 'song' }] }, null]) {
      let given: unknown = wrong
      const { box, ids } = setup({ load: async () => given as SearchAnswer<Row> })
      box.type('halo')
      await rest()
      expect(box.state()).toMatchObject({ panel: 'suggestions', status: 'error', found: false })
      given = answer(['song', 'halo'])
      box.type('hal')
      box.type('halo')
      await rest()
      expect(ids()).toEqual(['halo'])
    }
  })

  test('rows that are nothing, a getter that throws, or a bad answer given in advance never break the box', async () => {
    const throws = {
      groups: [],
      get extra(): never {
        throw new Error('no')
      },
    }
    for (const wrong of [{ groups: [{ kind: 'song', rows: [null] }] }, { groups: [null] }, throws]) {
      const answers = new Map([[' halo', wrong as unknown as SearchAnswer<Row>]])
      const { box, ids, asked } = setup({ answers })
      box.type('halo')
      await rest()
      expect(ids()).toEqual(['halo', 'hello', 'adele'])
      expect(asked).toEqual(['halo'])
      const loaded = setup({ load: async () => wrong as unknown as SearchAnswer<Row> })
      loaded.box.type('halo')
      await rest()
      expect(loaded.box.state()).toMatchObject({ status: 'error', found: false })
      loaded.box.type('hal')
      await rest()
      expect(loaded.box.state().status).toBe('error')
    }
  })

  test('an answer made of a class works as a plain one', async () => {
    class Group {
      kind = 'song'
      get rows() {
        return [{ id: 'halo' }]
      }
    }
    class Answer {
      groups = [new Group()]
      get keep() {
        return false
      }
    }
    const answers = new Map<string, SearchAnswer<Row>>()
    const { box, ids } = setup({ answers, load: async () => new Answer() })
    box.type('halo')
    await rest()
    expect(ids()).toEqual(['halo'])
    expect(answers.size).toBe(0)
  })

  test('stopped, then used again: it asks again, with no older rows', async () => {
    const { box, asked } = setup()
    box.type('mar')
    await rest()
    box.type('mars')
    box.stop()
    expect(box.state().panel).toBeNull()
    box.open()
    expect(box.state().groups).toEqual([])
    await rest()
    expect(asked).toEqual(['mar', 'mars'])
  })

  test('another language: asked again, and kept under the language it was asked in', async () => {
    let language = 'en'
    const answers = new Map<string, SearchAnswer<Row>>()
    const { box, asked } = setup({
      answers,
      get language() {
        return language
      },
    })
    box.type('halo')
    language = 'fr'
    await rest()
    expect([...answers.keys()]).toEqual(['fr halo'])
    box.close()
    language = 'es'
    box.open()
    expect(box.state().groups).toEqual([])
    await rest()
    expect(asked).toEqual(['halo', 'halo'])
  })

  test('the recent list changed in another tab drops the highlight', () => {
    const storage = browser(JSON.stringify(['alpha', 'beta']))
    const { box, went } = setup({ recent: recentSearches({ key: 'app:recent' }) })
    box.subscribe(() => {})
    box.open()
    box.key(key('ArrowDown'))
    storage.elsewhere(JSON.stringify(['gamma', 'alpha', 'beta']))
    expect(box.state()).toMatchObject({ active: -1 })
    expect(box.key(key('Enter'))).toBe(false)
    expect(went).toEqual([])
  })

  test('a filter the page no longer has is not used; on a results page, Enter searches one letter too', () => {
    let kinds = ['artist', 'song']
    const { box, went } = setup({
      text: 'halo',
      get kinds() {
        return kinds
      },
    })
    box.choose('song')
    kinds = ['artist']
    box.submit()
    expect(went).toEqual(['search halo'])
    const told: string[] = []
    const results = setup({ onFollow: (query) => told.push(query) })
    results.box.type('愛')
    results.box.submit()
    expect(told).toEqual(['愛'])
  })

  test('the cut never leaves half a character or a space at the end', () => {
    const { box, went } = setup({ text: `${'x'.repeat(99)}😀` })
    box.submit()
    expect(went).toEqual([`search ${'x'.repeat(99)}`])
    expect(setup({ text: `${'y'.repeat(99)} tail` }).box.state().query).toBe('y'.repeat(99))
    browser(JSON.stringify(['ab\ud83d']))
    const recent = recentSearches({ key: 'app:recent' })
    recent.start()
    expect(recent.list()).toEqual([{ query: 'ab' }])
  })

  test('Enter before the answer: the older rows never stay under the new text', async () => {
    const { box, went } = setup()
    box.type('mar')
    await rest()
    box.type('mars')
    box.submit()
    expect(went).toEqual(['search mars'])
    box.open()
    expect(box.state().groups).toEqual([])
    await rest()
    expect(box.state()).toMatchObject({ status: 'done', query: 'mars', found: true })
  })

  test('new rows drop the highlight, so Enter never opens a row that wasn’t highlighted', async () => {
    const { box, went } = setup({ load: async (query) => answer(query === 'ma' ? ['song', 'a', 'b'] : ['song', 'c', 'd']) })
    box.type('ma')
    await rest()
    box.type('mar')
    box.key(key('ArrowDown'))
    expect(box.state().active).toBe(0)
    await rest()
    expect(box.state().active).toBe(-1)
    expect(box.key(key('Enter'))).toBe(false)
    expect(went).toEqual([])
  })

  test('a very long text from the address is cut to the field’s limit', async () => {
    const { box, asked, went } = setup({ text: 'x'.repeat(100_000) })
    box.open()
    await rest()
    box.submit()
    expect(asked[0]).toHaveLength(100)
    expect(went[0]).toBe(`search ${'x'.repeat(100)}`)
  })
})

test('every language says everything', () => {
  for (const text of Object.values(SEARCH_TEXT)) {
    expect(Object.keys(text)).toEqual(Object.keys(SEARCH_TEXT.en))
    for (const words of [text.none, text.seeAll, text.remove]) expect(words('halo')).toContain('halo')
  }
})
