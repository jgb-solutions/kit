import { describe, expect, test } from 'bun:test'
import { type CommitStatus, type Config, decide, describeStamp, type Facts, neverStamped, parseConfig, testsDropped } from './policy.ts'

const SHA = 'a'.repeat(40)
const TREE = 'b'.repeat(40)
const config: Config = { account: 'owner', branch: 'main', steps: [], neverStamp: [], requiredEnv: [] }
const stamp = (over: Partial<CommitStatus> = {}): CommitStatus => ({
  id: 1,
  context: 'mac/checks',
  state: 'success',
  description: describeStamp(TREE, 900),
  creator: { login: 'Owner' },
  ...over,
})
const facts = (over: Partial<Facts> = {}): Facts => ({
  sha: SHA,
  tree: TREE,
  stampedTree: TREE,
  upToDate: true,
  changed: ['apps/web/src/lib/Chart.svelte'],
  statuses: [stamp()],
  ...over,
})

test('stamped: the account’s own stamp, for these files, on an up-to-date branch', () => {
  expect(decide(facts(), config)).toEqual({ stamped: true, sha: SHA, reason: `Passed on the Mac: ${SHA} (900 tests)` })
})

describe('any doubt runs everything', () => {
  const cases: [string, Partial<Facts>][] = [
    ['no stamp', { statuses: [] }],
    ['another check’s status', { statuses: [stamp({ context: 'other' })] }],
    ['a failed stamp', { statuses: [stamp({ state: 'failure' })] }],
    ['a newer failure after a success', { statuses: [stamp(), stamp({ id: 2, state: 'failure' })] }],
    ['another account', { statuses: [stamp({ creator: { login: 'github-actions[bot]' } })] }],
    ['no account', { statuses: [stamp({ creator: null })] }],
    ['another commit’s files', { statuses: [stamp({ description: describeStamp('c'.repeat(40), 900) })] }],
    ['a description that isn’t a stamp', { statuses: [stamp({ description: `tree=${TREE} tests=0` })] }],
    ['a merge that changed the files', { stampedTree: 'c'.repeat(40) }],
    ['a branch behind main', { upToDate: false }],
    ['no list of changes', { changed: [] }],
    ['a list cut at GitHub’s limit', { changed: Array.from({ length: 300 }, (_, i) => `a${i}.svelte`) }],
    ['one sensitive file among others', { changed: ['a.svelte', 'src/lib/server/auth.ts'] }],
  ]
  test.each(cases)('%s', (_name, over) => {
    expect(decide(facts(over), config).stamped).toBe(false)
  })
})

test('sensitive paths, camel case included', () => {
  const always = [
    'src/auth/x.ts', 'src/googleAuth.ts', 'src/lib/AccountPicture.svelte', 'src/routes/sign-in/+page.svelte', 'src/rate-limit.ts',
    'src/db/index.ts', 'drizzle/0001_x.sql', 'security-headers.ts', 'package.json', 'apps/web/package.json', 'bun.lock', 'Dockerfile',
    'apps/web/Dockerfile.jobs', '.dockerignore', '.github/workflows/ci.yml', '.github/mac-stamp.json', 'bunfig.toml', 'patches/a.patch',
    'scripts/mac-checks.ts', 'playwright.config.ts',
  ] // prettier-ignore
  expect(neverStamped(always, config).map(({ path }) => path)).toEqual(always)
  expect(neverStamped(['src/author.ts', 'src/lib/Chart.svelte', 'docs/AUTHORS.md', 'src/limited-edition.ts'], config)).toEqual([])
  const own = { neverStamp: [{ category: 'jobs', pattern: /(^|\/)jobs\// }] }
  expect(neverStamped(['src/jobs/charts.ts'], own)).toEqual([{ path: 'src/jobs/charts.ts', category: 'jobs' }])
})

test('a drop of over 2% of the tests is refused', () => {
  expect([testsDropped(980, 1000), testsDropped(979, 1000), testsDropped(5, null), testsDropped(1100, 1000)]).toEqual([
    false,
    true,
    false,
    false,
  ])
})

describe('mac-stamp.json', () => {
  const good = { account: 'owner', steps: [{ label: 'test', command: ['bun', 'test'], tests: 'bun' }] }
  test('defaults', () => {
    expect(parseConfig(JSON.stringify(good))).toMatchObject({
      branch: 'main',
      steps: [{ cwd: '.', env: {}, timeoutMinutes: null }],
      neverStamp: [],
    })
  })
  const bad: [string, object][] = [
    ['a misspelled field', { ...good, neverStamps: [] }],
    ['no account', { steps: good.steps }],
    ['no test step', { ...good, steps: [{ label: 'lint', command: ['bun', 'lint'] }] }],
    ['an empty command', { ...good, steps: [{ label: 'x', command: [], tests: 'bun' }] }],
    ['a folder outside the repo', { ...good, steps: [{ ...good.steps[0], cwd: '../x' }] }],
    ['a broken pattern', { ...good, neverStamp: [{ category: 'x', pattern: '(' }] }],
  ]
  test.each(bad)('refuses %s', (_name, value) => {
    expect(() => parseConfig(JSON.stringify(value))).toThrow()
  })
})
