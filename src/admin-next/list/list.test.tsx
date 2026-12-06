import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseListQuery, type ListSpec } from './query'
import { ResourceIndex, type ListColumn, type ResourceIndexProps } from './ResourceIndex'
import { noSelection, selectedCount, selectionState, togglePage, toggleRange, toggleRow } from './selection'
import { adminListTextEn, adminListTextEs, adminListTextFr, adminListTextHt } from './text'

const page = ['a', 'b', 'c', 'd', 'e']

describe('selection', () => {
  test('rows on and off; the header checkbox goes none → some → page', () => {
    let selection = toggleRow(noSelection, 'b', page)
    expect(selectionState(selection, page)).toBe('some')
    selection = togglePage(selection, page)
    expect(selectionState(selection, page)).toBe('page')
    expect(selectionState(togglePage(selection, page), page)).toBe('none')
    expect(selectionState(noSelection, page)).toBe('none')
  })

  test('a range takes the clicked row’s new state, in either direction', () => {
    const on = toggleRange(toggleRow(noSelection, 'b', page), 'b', 'd', page)
    expect([...on.ids].sort()).toEqual(['b', 'c', 'd'])
    const off = toggleRange(on, 'd', 'c', page)
    expect([...off.ids]).toEqual(['b'])
    // No anchor yet: just the row.
    expect([...toggleRange(noSelection, undefined, 'c', page).ids]).toEqual(['c'])
  })

  test('"all matching" counts the list, and leaving it keeps the page', () => {
    const all = { ids: new Set(page), all: true }
    expect(selectionState(all, page)).toBe('all')
    expect(selectedCount(all, 2481)).toBe(2481)
    const less = toggleRow(all, 'a', page)
    expect(less.all).toBe(false)
    expect(selectedCount(less, 2481)).toBe(4)
  })
})

type Row = { id: string; name: string; posts: number }
const spec: ListSpec = { views: ['all', 'admins'], filters: [{ key: 'status', options: ['active'] }], sorts: ['name', 'posts'] }
const columns: ListColumn<Row>[] = [
  { key: 'name', header: 'Name', sort: 'name', cell: (row) => row.name },
  { key: 'posts', header: 'Posts', align: 'end', sort: 'posts', cell: (row) => row.posts },
]
const render = (props: Partial<ResourceIndexProps<Row>> = {}, search = '') =>
  renderToStaticMarkup(
    <ResourceIndex<Row>
      resource={{ singular: 'user', plural: 'users', title: 'Users' }}
      pathname="/admin/users"
      spec={spec}
      query={parseListQuery(new URLSearchParams(search), spec)}
      onQueryChange={() => {}}
      views={[
        { key: 'all', label: 'All' },
        { key: 'admins', label: 'Admins' },
      ]}
      columns={columns}
      rows={[
        { id: 'u1', name: 'Ada', posts: 3 },
        { id: 'u2', name: 'Grace', posts: 1200 },
      ]}
      rowId={(row) => row.id}
      rowLabel={(row) => row.name}
      rowHref={(row) => `/admin/users/${row.id}`}
      total={31_487}
      pageInfo={{ next: 'u2' }}
      bulkActions={[{ key: 'suspend', label: 'Suspend', run: () => {} }]}
      {...props}
    />,
  )

describe('ResourceIndex', () => {
  test('a real table: caption, column headers, each row named by its linked primary cell', () => {
    const html = render()
    expect(html).toMatch(/<caption id="[^"]+"><span data-slot="visually-hidden">Users<\/span><\/caption>/)
    expect(html).toContain('<th scope="col" role="columnheader" data-align="end"')
    expect(html).toMatch(/<th scope="row" role="rowheader"[^>]*><a href="\/admin\/users\/u1" data-slot="admin-row-link">Ada<\/a><\/th>/)
    expect(html).toContain('aria-label="Select Ada"')
    expect(html).toContain('aria-label="Select all on this page"')
  })

  test('the sorted column says its order; the others have none', () => {
    expect(render({}, '?sort=-posts')).toContain('aria-sort="descending"')
    expect(render({}, '?sort=-posts').match(/aria-sort=/g)).toHaveLength(1)
  })

  test('views are links that keep the sort, the current one marked', () => {
    const html = render({}, '?sort=name&status=active')
    expect(html).toContain('href="/admin/users?view=admins&amp;sort=name" data-slot="admin-view"')
    expect(html).toMatch(/href="\/admin\/users\?sort=name" data-slot="admin-view" aria-current="page"/)
  })

  test('pages are links with the cursor; no previous page is a disabled link', () => {
    const html = render({}, '?status=active')
    expect(html).toContain('href="/admin/users?status=active&amp;after=u2" data-slot="admin-list-pager" aria-label="Next page"')
    expect(html).toContain('role="link" aria-disabled="true" aria-label="Previous page"')
    expect(html).toContain('about 31,500 users')
    expect(render({ totalExact: true })).toContain('31,487 users')
  })

  test('the first load shows skeleton rows, busy; no count or pages yet', () => {
    const html = render({ rows: undefined, total: undefined })
    expect(html.match(/data-slot="admin-skeleton-row"/g)).toHaveLength(8)
    expect(html).toContain('aria-busy="true"')
    expect(html).not.toContain('admin-index-footer')
  })

  test('empty: the first-time state, or "no results" with Clear filters when filtered', () => {
    const first = render({ rows: [], total: 0, emptyState: <p>No users yet</p> })
    expect(first).toContain('No users yet')
    const filtered = render({ rows: [], total: 0, emptyState: <p>No users yet</p> }, '?q=zed')
    expect(filtered).not.toContain('No users yet')
    expect(filtered).toContain('Nothing matches “zed”.')
    expect(filtered).toContain('Clear filters')
  })

  test('one table for every width: each cell says its part and its column for the stacked cards', () => {
    const html = render()
    expect(html).not.toContain('admin-list-rows')
    expect(html).toContain('data-phone="title"')
    expect(html).toContain('data-phone="value" data-label="Posts"')
    expect(html.match(/role="row"/g)).toHaveLength(3)
  })

  test('no bulk actions, no checkboxes', () => {
    expect(render({ bulkActions: [] })).not.toContain('type="checkbox"')
  })

  test('a row whose href is not a path on this site gets no link', () => {
    for (const bad of ['https://evil.example/x', '//evil.example', '/\\evil.example', 'javascript:alert(1)']) {
      const html = render({ rowHref: () => bad })
      expect(html, bad).not.toContain('evil.example')
      expect(html, bad).not.toContain('javascript:')
      expect(html, bad).not.toContain('data-slot="admin-row-link" href')
      expect(html, bad).toContain('Ada')
    }
  })
})

describe('admin list words', () => {
  test('every language has every word', () => {
    const keys = Object.keys(adminListTextEn).sort()
    for (const text of [adminListTextFr, adminListTextEs, adminListTextHt]) {
      expect(Object.keys(text).sort()).toEqual(keys)
      expect(text.results('3', 'users', 'user', 3)).toContain('3')
    }
  })
})
