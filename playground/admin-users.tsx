/**
 * The playground's users list: 2,481 made-up people behind a pretend server that answers after a
 * short wait, so the list's live updates, loading bar, view transitions and undo can be seen.
 */
import { useEffect, useRef, useState } from 'react'
import { useAdminToast } from '../src/admin-next/feedback'
import type { AdminLink } from '../src/admin-next/frame'
import {
  ResourceIndex,
  type BulkTarget,
  type ListColumn,
  type ListFilter,
  type ListQuery,
  type ListSortOption,
  type ListSpec,
  listQueryString,
} from '../src/admin-next/list'
import { Avatar, Badge, Button, EmptyActions, Empty, EmptyDescription, EmptyTitle } from '../src/ui'

type Status = 'active' | 'suspended' | 'banned'
type User = { id: string; name: string; email: string; role: 'user' | 'admin'; status: Status; posts: number; joined: number }

const first = [
  'Ada',
  'Grace',
  'Alan',
  'Katherine',
  'Linus',
  'Margaret',
  'Tim',
  'Radia',
  'Dennis',
  'Barbara',
  'Ken',
  'Frances',
  'Guido',
  'Hedy',
  'Edsger',
  'Joan',
  'Vint',
  'Mary',
  'Donald',
  'Annie',
]
const last = [
  'Lovelace',
  'Hopper',
  'Turing',
  'Johnson',
  'Torvalds',
  'Hamilton',
  'Berners-Lee',
  'Perlman',
  'Ritchie',
  'Liskov',
  'Thompson',
  'Allen',
  'van Rossum',
  'Lamarr',
  'Dijkstra',
  'Clarke',
  'Cerf',
  'Jackson',
  'Knuth',
  'Easley',
]

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 5)
// The same people on every load: a small seeded generator.
let seed = 7
const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
const db: User[] = Array.from({ length: 2481 }, (_, index) => {
  const name = `${first[Math.floor(random() * first.length)]} ${last[Math.floor(random() * last.length)]}`
  const roll = random()
  return {
    id: `u${String(index + 1).padStart(4, '0')}`,
    name,
    email: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}${index + 1}@example.com`,
    role: random() < 0.03 ? 'admin' : 'user',
    status: roll < 0.08 ? 'suspended' : roll < 0.1 ? 'banned' : 'active',
    posts: Math.floor(random() ** 3 * 4000),
    joined: NOW - Math.floor(random() * 900) * DAY,
  }
})

export const usersSpec: ListSpec = {
  views: ['all', 'admins', 'suspended'],
  filters: [
    { key: 'status', options: ['active', 'suspended', 'banned'], multiple: true },
    { key: 'role', options: ['user', 'admin'] },
  ],
  sorts: ['joined', 'name', 'posts'],
}

const PAGE = 50
const NONE: User[] = []

function matching(query: ListQuery): User[] {
  const search = query.search.toLowerCase()
  const status = query.filters.status
  const role = query.filters.role
  const rows = db.filter(
    (user) =>
      (query.view !== 'admins' || user.role === 'admin') &&
      (query.view !== 'suspended' || user.status === 'suspended') &&
      (!search || user.name.toLowerCase().includes(search) || user.email.includes(search)) &&
      (!status || status.includes(user.status)) &&
      (!role || role.includes(user.role)),
  )
  const { key, direction } = query.sort
  const sign = direction === 'asc' ? 1 : -1
  return rows.sort((a, b) => {
    const order = key === 'name' ? a.name.localeCompare(b.name) : key === 'posts' ? a.posts - b.posts : a.joined - b.joined
    return sign * order || a.id.localeCompare(b.id)
  })
}

type Page = { rows: User[]; total: number; pageInfo: { next?: string; previous?: string } }

/** The pretend server: keyset pages of 50, answered after 250–600 ms (the first after 700 ms). */
function fetchUsers(query: ListQuery, wait: number): Promise<Page> {
  const rows = matching(query)
  let start = 0
  if (query.cursor && 'after' in query.cursor) start = rows.findIndex((user) => user.id === (query.cursor as { after: string }).after) + 1
  if (query.cursor && 'before' in query.cursor)
    start = Math.max(0, rows.findIndex((user) => user.id === (query.cursor as { before: string }).before) - PAGE)
  const page = rows.slice(start, start + PAGE)
  const result: Page = {
    rows: page.map((user) => ({ ...user })),
    total: rows.length,
    pageInfo: {
      ...(start + PAGE < rows.length && page.length ? { next: page[page.length - 1]!.id } : {}),
      ...(start > 0 && page.length ? { previous: page[0]!.id } : {}),
    },
  }
  return new Promise((resolve) => setTimeout(() => resolve(result), wait))
}

/** As TanStack Query with `placeholderData: keepPreviousData`: the last page stays while the next loads. */
function useUsers(query: ListQuery) {
  const key = listQueryString(query, usersSpec)
  const [data, setData] = useState<(Page & { key: string }) | undefined>(undefined)
  const [version, setVersion] = useState(0)
  const firstLoad = useRef(true)
  useEffect(() => {
    let live = true
    const wait = firstLoad.current ? 700 : 250 + Math.random() * 350
    firstLoad.current = false
    fetchUsers(query, wait).then((page) => live && setData({ ...page, key }))
    return () => {
      live = false
    }
    // The key is the query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version])
  return {
    data,
    refreshing: data !== undefined && data.key !== key,
    /** An optimistic change: the rows on screen change now, the server's answer follows. */
    update: (change: (user: User) => User) => setData((current) => current && { ...current, rows: current.rows.map(change) }),
    refetch: () => setVersion((n) => n + 1),
  }
}

const statusBadge: Record<Status, { variant: 'success' | 'warning' | 'destructive'; label: string }> = {
  active: { variant: 'success', label: 'Active' },
  suspended: { variant: 'warning', label: 'Suspended' },
  banned: { variant: 'destructive', label: 'Banned' },
}
const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })
const number = new Intl.NumberFormat('en')

const columns: ListColumn<User>[] = [
  {
    key: 'name',
    header: 'Name',
    sort: 'name',
    cell: (user) => (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
        <Avatar name={user.name} size="sm" decorative />
        {user.name}
      </span>
    ),
  },
  { key: 'email', header: 'Email', cell: (user) => <span style={{ color: 'var(--muted-foreground)' }}>{user.email}</span> },
  { key: 'role', header: 'Role', cell: (user) => (user.role === 'admin' ? <Badge variant="info">Admin</Badge> : 'User') },
  {
    key: 'status',
    header: 'Status',
    cell: (user) => <Badge variant={statusBadge[user.status].variant}>{statusBadge[user.status].label}</Badge>,
  },
  { key: 'posts', header: 'Posts', align: 'end', sort: 'posts', cell: (user) => number.format(user.posts) },
  { key: 'joined', header: 'Joined', align: 'end', sort: 'joined', cell: (user) => date.format(user.joined) },
]

const filters: ListFilter[] = [
  {
    key: 'status',
    label: 'Status',
    options: [
      { value: 'active', label: 'Active' },
      { value: 'suspended', label: 'Suspended' },
      { value: 'banned', label: 'Banned' },
    ],
  },
  {
    key: 'role',
    label: 'Role',
    options: [
      { value: 'user', label: 'User' },
      { value: 'admin', label: 'Admin' },
    ],
  },
]

const sortOptions: ListSortOption[] = [
  { key: 'joined', label: 'Joined', ascending: 'oldest first', descending: 'newest first' },
  { key: 'name', label: 'Name', ascending: 'A–Z', descending: 'Z–A' },
  { key: 'posts', label: 'Posts', ascending: 'fewest first', descending: 'most first' },
]

export function UsersPage({
  query,
  onQueryChange,
  renderLink,
  empty,
}: {
  query: ListQuery
  onQueryChange: (query: ListQuery) => void
  renderLink: AdminLink
  /** `?empty=1`: the first-time empty state. */
  empty: boolean
}) {
  const toast = useAdminToast()
  const { data, refreshing, update, refetch } = useUsers(query)

  const setStatus = (status: Status, verb: string) => (target: BulkTarget) => {
    const ids = new Set(target.all ? matching(target.query).map((user) => user.id) : target.ids)
    const before = new Map(db.filter((user) => ids.has(user.id)).map((user) => [user.id, user.status]))
    // Optimistic: the rows change now; the "server" (db) takes the change too.
    update((user) => (ids.has(user.id) ? { ...user, status } : user))
    for (const user of db) if (ids.has(user.id)) user.status = status
    const count = ids.size
    toast({
      message: `${number.format(count)} ${count === 1 ? 'user' : 'users'} ${verb}`,
      action: {
        label: 'Undo',
        run: () => {
          for (const user of db) {
            const was = before.get(user.id)
            if (was) user.status = was
          }
          update((user) => ({ ...user, status: before.get(user.id) ?? user.status }))
          refetch()
        },
      },
    })
  }

  return (
    <ResourceIndex
      resource={{ singular: 'user', plural: 'users', title: 'Users' }}
      pathname="/admin/users"
      spec={usersSpec}
      query={query}
      onQueryChange={onQueryChange}
      views={[
        { key: 'all', label: 'All' },
        { key: 'admins', label: 'Admins' },
        { key: 'suspended', label: 'Suspended' },
      ]}
      filters={filters}
      sortOptions={sortOptions}
      columns={columns}
      rows={empty ? (data ? NONE : undefined) : data?.rows}
      refreshing={refreshing}
      rowId={(user) => user.id}
      rowLabel={(user) => user.name}
      rowHref={(user) => `/admin/users/${user.id}`}
      rowToMobile={(user) => ({
        primary: user.name,
        secondary: user.email,
        badge: <Badge variant={statusBadge[user.status].variant}>{statusBadge[user.status].label}</Badge>,
      })}
      total={empty ? 0 : data?.total}
      totalExact
      pageInfo={data?.pageInfo}
      bulkActions={[
        { key: 'activate', label: 'Activate', run: setStatus('active', 'activated') },
        { key: 'suspend', label: 'Suspend', destructive: true, run: setStatus('suspended', 'suspended') },
      ]}
      emptyState={
        <Empty>
          <EmptyTitle>No users yet</EmptyTitle>
          <EmptyDescription>People who sign up show here. You can also add someone yourself.</EmptyDescription>
          <EmptyActions>
            <Button>Add user</Button>
          </EmptyActions>
        </Empty>
      }
      renderLink={renderLink}
    />
  )
}
