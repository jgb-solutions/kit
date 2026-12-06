import { describe, expect, test } from 'bun:test'
import { activeFilterCount, changeList, listQueryString, parseListQuery, roughCount, type ListSpec } from './query'

const spec: ListSpec = {
  views: ['all', 'admins', 'suspended'],
  filters: [
    { key: 'status', options: ['active', 'suspended', 'banned'], multiple: true },
    { key: 'role', options: ['user', 'admin'] },
  ],
  sorts: ['created', 'name'],
}
const parse = (search: string) => parseListQuery(new URLSearchParams(search), spec)

describe('admin list query', () => {
  test('a plain URL is the default list, and the default list has a plain URL', () => {
    const query = parse('')
    expect(query).toEqual({
      view: 'all',
      search: '',
      filters: {},
      sort: { key: 'created', direction: 'desc' },
      cursor: undefined,
    })
    expect(listQueryString(query, spec)).toBe('')
  })

  test('round-trips every part, in a stable order', () => {
    const url = '?view=admins&q=ada&status=active%2Cbanned&role=admin&sort=name&after=abc_123'
    expect(listQueryString(parse(url), spec)).toBe(url)
    expect(parse('?sort=-name').sort).toEqual({ key: 'name', direction: 'desc' })
  })

  test('drops what the spec does not allow', () => {
    const query = parse('?view=evil&status=active&status=nope&role=user,admin&sort=password&after=<script>&q=' + 'x'.repeat(500))
    expect(query.view).toBe('all')
    expect(query.filters).toEqual({ status: ['active'], role: ['user'] })
    expect(query.sort.key).toBe('created')
    expect(query.cursor).toBeUndefined()
    expect(query.search).toHaveLength(200)
  })

  test('changes go back to the first page; paging keeps the rest', () => {
    const paged = parse('?q=ada&after=xyz')
    expect(changeList(paged, { type: 'search', search: 'bob' }, spec).cursor).toBeUndefined()
    expect(changeList(paged, { type: 'filter', key: 'status', values: ['banned'] }, spec)).toMatchObject({
      cursor: undefined,
      filters: { status: ['banned'] },
      search: 'ada',
    })
    expect(changeList(parse('?q=ada'), { type: 'page', cursor: { after: 'n2' } }, spec)).toMatchObject({
      search: 'ada',
      cursor: { after: 'n2' },
    })
  })

  test('a new view starts clean but keeps the sort', () => {
    const query = changeList(parse('?q=ada&status=active&sort=name'), { type: 'view', view: 'suspended' }, spec)
    expect(query).toMatchObject({ view: 'suspended', search: '', filters: {}, sort: { key: 'name', direction: 'asc' } })
  })

  test('sorting the same column again flips it; an empty filter is removed', () => {
    const byName = changeList(parse(''), { type: 'sort', key: 'name' }, spec)
    expect(byName.sort).toEqual({ key: 'name', direction: 'asc' })
    expect(changeList(byName, { type: 'sort', key: 'name' }, spec).sort.direction).toBe('desc')
    const filtered = parse('?status=active')
    expect(changeList(filtered, { type: 'filter', key: 'status', values: [] }, spec).filters).toEqual({})
    expect(activeFilterCount(parse('?status=active&role=user&q=a'))).toBe(3)
    expect(changeList(parse('?status=active&q=a'), { type: 'clearFilters' }, spec)).toMatchObject({ filters: {}, search: '' })
  })

  test('a cursor after wins over a cursor before; a bad one is dropped for the other', () => {
    expect(parse('?after=a1&before=b2').cursor).toEqual({ after: 'a1' })
    expect(parse('?before=b2&after=a1').cursor).toEqual({ after: 'a1' })
    expect(parse('?after=bad%20cursor&before=b2').cursor).toEqual({ before: 'b2' })
    expect(listQueryString(parse('?after=a1&before=b2'), spec)).toBe('?after=a1')
  })

  test('a spec mistake throws at once: a filter option with a comma, or no sort key', () => {
    const comma: ListSpec = { ...spec, filters: [{ key: 'tag', options: ['red,blue', 'green'], multiple: true }] }
    expect(() => parseListQuery(new URLSearchParams(''), comma)).toThrow(/comma/)
    // The type wants at least one sort key; a spec built at runtime is still checked.
    const noSorts = { ...spec, sorts: [] as unknown as ListSpec['sorts'] }
    expect(() => parseListQuery(new URLSearchParams(''), noSorts)).toThrow(/sorts/)
  })

  test('counts: exact to 1,000, then "about" three digits', () => {
    expect(roughCount(0)).toBe('0')
    expect(roughCount(1000)).toBe('1,000')
    expect(roughCount(31_487)).toBe('about 31,500')
    expect(roughCount(2_481_337)).toBe('about 2,480,000')
    expect(roughCount(Number.NaN)).toBe('0')
    expect(roughCount(5000, (n) => `environ ${n}`)).toBe('environ 5,000')
  })
})
