/**
 * The action's program: may CI trust the Mac's checks for this commit? Reads the facts from GitHub's API with the
 * job's read-only token, asks policy.ts, and writes `stamped`, `sha` and `reason` to the job's outputs. It reads
 * mac-stamp.json from the branch, never from the pull request, and never runs or loads the repo's own files.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { CONFIG_PATH, decide, parseConfig, type CommitStatus, type Decision } from './policy.ts'

export type Get = (path: string) => Promise<unknown>

/** One field of an API answer, or a readable error: nothing here is assumed to be there. */
function at(value: unknown, ...keys: (string | number)[]): unknown {
  let current = value
  for (const key of keys) {
    if (typeof current !== 'object' || current === null) throw new Error(`GitHub's answer has no "${keys.join('.')}"`)
    current = Reflect.get(current, key)
  }
  return current
}
function str(value: unknown, ...keys: (string | number)[]): string {
  const found = at(value, ...keys)
  if (typeof found !== 'string' || found === '') throw new Error(`GitHub's answer has no "${keys.join('.')}"`)
  return found
}
function items(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error("GitHub's answer isn't a list")
  return value
}

const files = (comparison: unknown) =>
  items(at(comparison, 'files')).flatMap((file) => {
    const before = at(file, 'previous_filename')
    return typeof before === 'string' ? [str(file, 'filename'), before] : [str(file, 'filename')]
  })

const statuses = (answer: unknown): CommitStatus[] =>
  items(answer).map((status) => {
    const id = at(status, 'id')
    if (typeof id !== 'number') throw new Error('a status without an id')
    const description = at(status, 'description')
    const creator = at(status, 'creator')
    return {
      id,
      context: str(status, 'context'),
      state: str(status, 'state'),
      description: typeof description === 'string' ? description : null,
      creator: creator ? { login: str(creator, 'login') } : null,
    }
  })

const readConfig = async (get: Get, sha: string) =>
  parseConfig(Buffer.from(str(await get(`contents/${CONFIG_PATH}?ref=${sha}`), 'content'), 'base64').toString('utf8'))

/** Throws when anything is missing: the caller turns that into "not stamped". */
export async function decideFromGitHub(eventName: string, event: unknown, get: Get): Promise<Decision> {
  if (eventName === 'pull_request') {
    const sha = str(event, 'pull_request', 'head', 'sha')
    const base = str(event, 'pull_request', 'base', 'ref')
    // The branch's tip now: the event's own base commit can be older.
    const tip = str(await get(`git/ref/heads/${base}`), 'object', 'sha')
    const config = await readConfig(get, tip)
    if (base !== config.branch) return { stamped: false, reason: `not a pull request to ${config.branch}` }
    const [head, comparison, stamps] = await Promise.all([
      get(`git/commits/${sha}`),
      get(`compare/${tip}...${sha}`),
      get(`commits/${sha}/statuses?per_page=100`),
    ])
    const tree = str(head, 'tree', 'sha')
    // "ahead": it has everything the branch has. "behind" and "diverged" don't.
    const upToDate = at(comparison, 'status') === 'ahead'
    return decide({ sha, tree, stampedTree: tree, upToDate, changed: files(comparison), statuses: statuses(stamps) }, config)
  }
  if (eventName === 'push') {
    const merge = await get(`git/commits/${str(event, 'after')}`)
    const parents = items(at(merge, 'parents'))
    if (parents.length !== 2) return { stamped: false, reason: 'not a merge' }
    const [first, second] = [str(parents, 0, 'sha'), str(parents, 1, 'sha')]
    // A push can bring several merges: one run then stands for all of them, so only the newest being stamped isn't enough.
    if (str(event, 'before') !== first) return { stamped: false, reason: 'more than one merge in this push' }
    const config = await readConfig(get, first)
    if (str(event, 'ref') !== `refs/heads/${config.branch}`) return { stamped: false, reason: `not a push to ${config.branch}` }
    const [merged, comparison, stamps] = await Promise.all([
      get(`git/commits/${second}`),
      get(`compare/${first}...${str(merge, 'sha')}`),
      get(`commits/${second}/statuses?per_page=100`),
    ])
    return decide(
      {
        sha: second,
        tree: str(merge, 'tree', 'sha'),
        stampedTree: str(merged, 'tree', 'sha'),
        upToDate: true,
        changed: files(comparison),
        statuses: statuses(stamps),
      },
      config,
    )
  }
  return { stamped: false, reason: `"${eventName}" always runs everything` }
}

if (import.meta.main) {
  const need = (name: string) => {
    const value = process.env[name]
    if (!value) throw new Error(`${name} isn't set`)
    return value
  }
  let decision: Decision
  try {
    const [api, repo, token] = [need('GITHUB_API_URL'), need('GITHUB_REPOSITORY'), need('GITHUB_TOKEN')]
    const get: Get = async (path) => {
      const response = await fetch(`${api}/repos/${repo}/${path}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
        signal: AbortSignal.timeout(20_000),
      })
      if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`)
      return response.json()
    }
    decision = await decideFromGitHub(need('GITHUB_EVENT_NAME'), JSON.parse(readFileSync(need('GITHUB_EVENT_PATH'), 'utf8')), get)
  } catch (error) {
    // Not a failure of the job: CI just runs everything.
    decision = { stamped: false, reason: `couldn't check: ${error instanceof Error ? error.message : String(error)}` }
  }
  // File names end up in the reason: one line, and no way to write another output or workflow command.
  const reason = decision.reason.replace(/[\r\n%]+/g, ' ').slice(0, 1000)
  appendFileSync(need('GITHUB_OUTPUT'), `stamped=${decision.stamped}\nsha=${decision.stamped ? decision.sha : ''}\nreason=${reason}\n`)
  console.log(`::notice title=Mac stamp::${decision.stamped ? reason : `CI runs everything: ${reason}`}`)
}
