/**
 * The rules of the Mac stamp: a commit whose checks all passed on a developer's Mac isn't tested again in CI.
 * `run.ts` runs the checks and stamps the commit; `decide.ts` (the action) asks this file whether CI may trust
 * the stamp. Pure functions, no network: any doubt, missing field or sensitive path answers "not stamped", and
 * CI runs everything.
 */

export const STAMP_CONTEXT = 'mac/checks'
export const STAMP_REF_PREFIX = 'refs/mac-checks/'
/** Each repo's own part. Under .github/, so a change to it is itself never stamped. */
export const CONFIG_PATH = '.github/mac-stamp.json'
/** GitHub's compare API lists at most this many files. */
export const COMPARE_FILE_LIMIT = 300
/** A run that passes over 2% fewer tests than the last stamped one is refused. */
const TEST_DROP_PERCENT = 2

export type Step = {
  label: string
  command: readonly [string, ...string[]]
  /** From the repo's root. Default: the root. */
  cwd: string
  env: Readonly<Record<string, string>>
  timeoutMinutes: number | null
  /** Whose results to count: `bun test`'s summary, or Playwright's JSON report. */
  tests: 'bun' | 'playwright' | null
}

export type NeverStamp = { category: string; pattern: RegExp }

export type Config = {
  /** The one GitHub account whose stamp counts. */
  account: string
  /** The branch stamped commits are merged into. */
  branch: string
  steps: readonly Step[]
  neverStamp: readonly NeverStamp[]
  /** Environment variables the steps need: the run refuses to start without them. */
  requiredEnv: readonly string[]
}

function fields(value: unknown, where: string, allowed: readonly string[]): Map<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${where} must be an object`)
  const map = new Map<string, unknown>(Object.entries(value))
  // A misspelled key must not quietly drop a rule.
  for (const key of map.keys()) if (!allowed.includes(key)) throw new Error(`${where}: unknown field "${key}"`)
  return map
}

function text(value: unknown, where: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${where} must be a non-empty string`)
  return value
}

function list(value: unknown, where: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error(`${where} must be a list`)
  return value
}

function parseStep(value: unknown, index: number): Step {
  const where = `steps[${index}]`
  const step = fields(value, where, ['label', 'command', 'cwd', 'env', 'timeoutMinutes', 'tests'])
  const [program, ...args] = list(step.get('command'), `${where}.command`).map((part) => text(part, `${where}.command`))
  if (program === undefined) throw new Error(`${where}.command is empty`)
  const cwd = step.has('cwd') ? text(step.get('cwd'), `${where}.cwd`) : '.'
  if (cwd.startsWith('/') || cwd.split('/').includes('..')) throw new Error(`${where}.cwd must stay inside the repo`)
  const env: Record<string, string> = {}
  if (step.has('env')) {
    const given = step.get('env')
    if (typeof given !== 'object' || given === null || Array.isArray(given)) throw new Error(`${where}.env must be an object`)
    for (const [name, content] of Object.entries(given)) env[name] = text(content, `${where}.env.${name}`)
  }
  const minutes = step.get('timeoutMinutes') ?? null
  if (minutes !== null && (typeof minutes !== 'number' || !(minutes > 0))) throw new Error(`${where}.timeoutMinutes must be above 0`)
  const tests = step.get('tests') ?? null
  if (tests !== null && tests !== 'bun' && tests !== 'playwright') throw new Error(`${where}.tests must be "bun" or "playwright"`)
  return { label: text(step.get('label'), `${where}.label`), command: [program, ...args], cwd, env, timeoutMinutes: minutes, tests }
}

/** Reads a repo's mac-stamp.json. Throws on anything it doesn't understand. */
export function parseConfig(json: string): Config {
  const config = fields(JSON.parse(json), 'mac-stamp.json', ['$comment', 'account', 'branch', 'steps', 'neverStamp', 'requiredEnv'])
  const steps = list(config.get('steps'), 'steps').map(parseStep)
  if (!steps.some((step) => step.tests !== null)) throw new Error('steps: at least one must count its tests')
  return {
    account: text(config.get('account'), 'account'),
    branch: config.has('branch') ? text(config.get('branch'), 'branch') : 'main',
    steps,
    neverStamp: list(config.get('neverStamp') ?? [], 'neverStamp').map((value, index) => {
      const rule = fields(value, `neverStamp[${index}]`, ['category', 'pattern'])
      return {
        category: text(rule.get('category'), `neverStamp[${index}].category`),
        pattern: new RegExp(text(rule.get('pattern'), `neverStamp[${index}].pattern`), 'i'),
      }
    }),
    requiredEnv: list(config.get('requiredEnv') ?? [], 'requiredEnv').map((name) => text(name, 'requiredEnv')),
  }
}

/** Matches a whole word of a path: `auth.ts`, `google-auth/`, `src/auth/x.ts`, but not `author.ts`. */
const word = (words: string) => new RegExp(`(^|[/._-])(${words})([/._-]|$)`, 'i')

/**
 * What always runs in CI, in every repo. A repo adds its own in `neverStamp` and can't take any of these away.
 * Deliberately broad: a false hit only costs a full CI run.
 */
const ALWAYS_IN_CI: readonly NeverStamp[] = [
  {
    category: 'sign-in, accounts or sessions',
    pattern: word(
      'auth|oauth|accounts?|sessions?|cookies?|sign-?in|sign-?up|signed-in|sign-?out|log-?in|log-?out|passkeys?|passwords?|tokens?|roles?|permissions?',
    ),
  },
  { category: 'security', pattern: word('security|csp|csrf|cors|ssrf|cf-access|access|secrets?|crypto|private') },
  { category: 'limits', pattern: word('limits?|limiter|rate-?limits?|budgets?|brake|quotas?') },
  { category: 'payments', pattern: word('payments?|billing|stripe|checkout|subscriptions?') },
  { category: 'database', pattern: word('db|databases?|drizzle|migrations?|migrate|schemas?|sql|sqlite|sync|backups?|restore') },
  { category: 'CI', pattern: /^\.github\//i },
  { category: 'the image', pattern: /(^|\/)(Dockerfile[^/]*|[^/]*\.Dockerfile|\.dockerignore|(docker-)?compose[^/]*\.ya?ml)$/i },
  { category: 'packages', pattern: /(^|\/)(package\.json|bun\.lockb?|patches\/.*|\.npmrc|\.nvmrc|\.bun-version)$/i },
  { category: 'how the tests run', pattern: /(^|\/)(bunfig\.toml|playwright[^/]*\.config\.[^/]+|mac-(checks|stamp)[^/]*)$/i },
]

/** `src/GoogleAuth.ts` reads as `src/Google-Auth.ts`, so a word inside a camel-case name counts too. */
const splitCamelCase = (path: string) => path.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')

export function neverStamped(paths: readonly string[], config: Pick<Config, 'neverStamp'>): { path: string; category: string }[] {
  const rules = [...ALWAYS_IN_CI, ...config.neverStamp]
  return paths.flatMap((path) => {
    const rule = rules.find(({ pattern }) => pattern.test(path) || pattern.test(splitCamelCase(path)))
    return rule ? [{ path, category: rule.category }] : []
  })
}

const SHA = /^[0-9a-f]{40}$/
const DESCRIPTION = /^tree=([0-9a-f]{40}) tests=([1-9]\d{0,8})$/

export function describeStamp(tree: string, tests: number): string {
  const description = `tree=${tree} tests=${tests}`
  if (!DESCRIPTION.test(description)) throw new Error(`not a stamp: ${description}`)
  return description
}

export function parseStamp(description: string | null | undefined): { tree: string; tests: number } | null {
  const [, tree, tests] = DESCRIPTION.exec(description ?? '') ?? []
  return tree && tests ? { tree, tests: Number(tests) } : null
}

/** Refuses a run that passed clearly fewer tests than the last stamped one: tests that stopped running look green. */
export function testsDropped(now: number, before: number | null): boolean {
  return before !== null && (before - now) * 100 > before * TEST_DROP_PERCENT
}

export type CommitStatus = { id: number; context: string; state: string; description: string | null; creator: { login: string } | null }

export function latestStamp(statuses: readonly CommitStatus[]): CommitStatus | null {
  return statuses
    .filter(({ context }) => context === STAMP_CONTEXT)
    .reduce<CommitStatus | null>((last, next) => (last && last.id > next.id ? last : next), null)
}

/** The stamp on one commit, if it is the configured account's and for exactly these files. */
export function readStamp(
  statuses: readonly CommitStatus[],
  config: Pick<Config, 'account'>,
  tree: string,
): { ok: true; tests: number } | { ok: false; reason: string } {
  const stamp = latestStamp(statuses)
  if (!stamp) return { ok: false, reason: `no ${STAMP_CONTEXT} status` }
  if (stamp.state !== 'success') return { ok: false, reason: `${STAMP_CONTEXT} is "${stamp.state}"` }
  if (stamp.creator?.login.toLowerCase() !== config.account.toLowerCase()) {
    return { ok: false, reason: `${STAMP_CONTEXT} wasn't set by the configured account` }
  }
  const parsed = parseStamp(stamp.description)
  if (!parsed) return { ok: false, reason: `${STAMP_CONTEXT}'s description isn't a stamp` }
  if (!SHA.test(tree) || parsed.tree !== tree) return { ok: false, reason: 'the stamp is for other files' }
  return { ok: true, tests: parsed.tests }
}

export type Facts = {
  /** The commit whose stamp counts: the pull request's head, or the merged head on a push. */
  sha: string
  /** The files CI is about to test, and those of `sha`. */
  tree: string
  stampedTree: string
  /** Does `sha` contain the branch's current tip? Always true on a push: the merge has it. */
  upToDate: boolean
  changed: readonly string[]
  statuses: readonly CommitStatus[]
}

export type Decision = { stamped: true; sha: string; reason: string } | { stamped: false; reason: string }

export function decide(facts: Facts, config: Config): Decision {
  const no = (reason: string): Decision => ({ stamped: false, reason })
  if (!SHA.test(facts.sha) || !SHA.test(facts.tree)) return no('not a commit')
  if (facts.tree !== facts.stampedTree) return no('the merge changed the files')
  if (!facts.upToDate) return no(`the branch doesn't contain the current ${config.branch}`)
  if (facts.changed.length === 0) return no('no changed files listed')
  if (facts.changed.length >= COMPARE_FILE_LIMIT) return no('too many changed files to list')
  const blocked = neverStamped(facts.changed, config)
  if (blocked.length > 0) {
    const some = blocked.slice(0, 5).map(({ path, category }) => `${path} (${category})`)
    return no(`always tested in CI: ${some.join(', ')}${blocked.length > 5 ? ` and ${blocked.length - 5} more` : ''}`)
  }
  const stamp = readStamp(facts.statuses, config, facts.tree)
  if (!stamp.ok) return no(stamp.reason)
  return { stamped: true, sha: facts.sha, reason: `Passed on the Mac: ${facts.sha} (${stamp.tests} tests)` }
}
