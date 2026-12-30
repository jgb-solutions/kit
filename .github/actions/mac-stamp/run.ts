/**
 * Runs a repo's checks on this Mac and, only when every one passes, stamps the commit so CI needn't repeat them.
 * Run from the repo, with everything committed (README.md):
 *
 *   MAC_STAMP_SLOT=<queue script> bun <this folder>/run.ts          # check, stamp, push the branch
 *   MAC_STAMP_SLOT=<queue script> bun <this folder>/run.ts --dry    # check only: pushes and stamps nothing
 *
 * MAC_STAMP_SLOT is the Mac's queue for heavy jobs, called as `<script> "<label>" <command…>`; the run refuses to
 * start without it ("none" runs at once, for a machine with no queue).
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import {
  CONFIG_PATH,
  describeStamp,
  latestStamp,
  neverStamped,
  parseConfig,
  parseStamp,
  STAMP_CONTEXT,
  STAMP_REF_PREFIX,
  testsDropped,
  type CommitStatus,
  type Step,
} from './policy.ts'

/** Sums `bun test`'s summary lines, also behind a task runner's prefix. Null when there is no summary at all. */
export function countBunTests(output: string): { passed: number; failed: number } | null {
  const plain = output.replace(/\x1b\[[0-9;]*m/g, '')
  const sum = (word: string) =>
    [...plain.matchAll(new RegExp(`^(?:.*[|:])?\\s*(\\d+) ${word}\\s*$`, 'gm'))].map((match) => Number(match[1]))
  const passed = sum('pass')
  if (passed.length === 0) return null
  const total = (numbers: readonly number[]) => numbers.reduce((a, b) => a + b, 0)
  return { passed: total(passed), failed: total(sum('fail')) }
}

/** Playwright's JSON report: a test that passed only on a second try counts as failed. */
export function countPlaywrightTests(report: string): { passed: number; failed: number } | null {
  const parsed: unknown = JSON.parse(report)
  const stats = typeof parsed === 'object' && parsed !== null && 'stats' in parsed ? parsed.stats : null
  if (typeof stats !== 'object' || stats === null) return null
  const count = (name: string) => {
    const value: unknown = Reflect.get(stats, name)
    return typeof value === 'number' ? value : NaN
  }
  const [passed, failed] = [count('expected'), count('unexpected') + count('flaky')]
  return Number.isNaN(passed) || Number.isNaN(failed) ? null : { passed, failed }
}

export function repoFromRemote(url: string): string | null {
  return (
    /^(?:git@github\.com:|https:\/\/github\.com\/|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1] ?? null
  )
}

class Refused extends Error {}
const refuse = (reason: string): never => {
  throw new Refused(reason)
}

function run(command: readonly string[], cwd: string): { ok: boolean; out: string; error: string } {
  const result = Bun.spawnSync([...command], { cwd, stdout: 'pipe', stderr: 'pipe' })
  return { ok: result.exitCode === 0, out: result.stdout.toString().trim(), error: result.stderr.toString().trim() }
}
function must(command: readonly string[], cwd: string, what: string): string {
  const result = run(command, cwd)
  return result.ok ? result.out : refuse(`${what}: ${result.error || result.out}`)
}

/** Runs one step with its output shown as it comes, and returns how many tests passed. */
async function runStep(step: Step, worktree: string, reports: string): Promise<number> {
  console.log(`\n==> ${step.label}`)
  const report = join(reports, 'playwright.json')
  rmSync(report, { force: true })
  const playwright = step.tests === 'playwright'
  const child = Bun.spawn([...step.command, ...(playwright ? ['--retries=0', '--reporter=list,json'] : [])], {
    cwd: join(worktree, step.cwd),
    env: { ...process.env, ...step.env, ...(playwright ? { PLAYWRIGHT_JSON_OUTPUT_FILE: report } : {}) },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    ...(step.timeoutMinutes ? { timeout: step.timeoutMinutes * 60_000 } : {}),
  })
  let output = ''
  const show = async (stream: ReadableStream<Uint8Array>, to: NodeJS.WriteStream) => {
    const decoder = new TextDecoder()
    for await (const chunk of stream) {
      const part = decoder.decode(chunk, { stream: true })
      output += part
      to.write(part)
    }
  }
  await Promise.all([show(child.stdout, process.stdout), show(child.stderr, process.stderr)])
  if ((await child.exited) !== 0) refuse(`${step.label} failed (${child.signalCode ?? `exit ${child.exitCode}`})`)
  if (step.tests === null) return 0
  const counts = playwright ? (existsSync(report) ? countPlaywrightTests(readFileSync(report, 'utf8')) : null) : countBunTests(output)
  if (!counts) return refuse(`${step.label}: no test results to count`)
  if (counts.failed > 0 || counts.passed === 0)
    refuse(`${step.label}: ${counts.passed} passed, ${counts.failed} failed or passed on a second try`)
  return counts.passed
}

function statusesOf(repo: string, sha: string, cwd: string): CommitStatus[] {
  const filter = '[.[] | {id, context, state, description, creator: (if .creator then {login: .creator.login} else null end)}]'
  // `gh` shapes the answer to exactly these fields.
  const parsed: CommitStatus[] = JSON.parse(
    must(['gh', 'api', `repos/${repo}/commits/${sha}/statuses?per_page=100`, '--jq', filter], cwd, 'reading the last stamp'),
  )
  return parsed
}

/** The test count of the newest stamp on the branch, or null before the first one. */
function lastStampedTests(repo: string, branch: string, account: string, cwd: string): number | null {
  for (const sha of must(['git', 'log', '-n', '30', '--format=%H', `origin/${branch}`], cwd, 'reading the branch').split('\n')) {
    const stamp = latestStamp(statusesOf(repo, sha, cwd))
    if (stamp?.state !== 'success' || stamp.creator?.login.toLowerCase() !== account.toLowerCase()) continue
    const parsed = parseStamp(stamp.description)
    if (parsed) return parsed.tests
  }
  return null
}

/** Checks the new commits for secrets before anything leaves the Mac. */
function scanForSecrets(range: string, root: string): void {
  const scanner = Bun.which('ggshield')
    ? ['ggshield', 'secret', 'scan', 'commit-range', range]
    : Bun.which('gitleaks')
      ? ['gitleaks', 'git', root, `--log-opts=${range}`, '--no-banner', '--redact']
      : refuse('no secret scanner: install ggshield or gitleaks')
  must(scanner, root, 'the secret scan')
}

async function main(dry: boolean): Promise<void> {
  const root = must(['git', 'rev-parse', '--show-toplevel'], process.cwd(), 'not in a git repo')
  const configFile = join(root, CONFIG_PATH)
  if (!existsSync(configFile)) refuse(`${CONFIG_PATH} is missing`)
  const config = parseConfig(readFileSync(configFile, 'utf8'))
  const missing = config.requiredEnv.filter((name) => !process.env[name])
  if (missing.length > 0) refuse(`set ${missing.join(', ')} first: the tests need it`)

  if (must(['git', 'status', '--porcelain'], root, 'git status') !== '') refuse('commit everything first, new files included')
  const branch = must(['git', 'branch', '--show-current'], root, 'reading the branch')
  if (branch === '' || branch === config.branch) refuse(`check out a branch other than ${config.branch}`)
  const repo =
    repoFromRemote(must(['git', 'config', '--get', 'remote.origin.url'], root, 'reading origin')) ?? refuse('origin is not on GitHub')
  must(['git', 'fetch', '--quiet', 'origin', config.branch], root, `fetching ${config.branch}`)
  const main = `origin/${config.branch}`
  if (!run(['git', 'merge-base', '--is-ancestor', main, 'HEAD'], root).ok) refuse(`merge ${main} into this branch first`)

  const sha = must(['git', 'rev-parse', 'HEAD'], root, 'reading the commit')
  const tree = must(['git', 'rev-parse', 'HEAD^{tree}'], root, 'reading the files')
  // -z and --no-renames: every name as it is, and both names of a moved file.
  const changed = must(['git', 'diff', '-z', '--no-renames', '--name-only', `${main}...HEAD`], root, 'listing the changes')
    .split('\0')
    .filter(Boolean)
  const blocked = neverStamped(changed, config)
  if (blocked.length > 0) {
    console.log('CI always tests these itself, so this commit gets no stamp:')
    for (const { path, category } of blocked) console.log(`  ${path} (${category})`)
    if (!dry) refuse('push it as usual; --dry runs the checks here anyway')
  }
  scanForSecrets(`${main}..HEAD`, root)
  if (!dry) {
    const user = must(['gh', 'api', 'user', '--jq', '.login'], root, 'reading the GitHub account')
    if (user.toLowerCase() !== config.account.toLowerCase()) refuse(`gh is signed in to an account ${CONFIG_PATH} doesn't name`)
  }

  // A clean copy of exactly this commit, beside the repo's other worktrees: nothing untracked or ignored can help a test pass.
  const common = must(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], root, 'finding the repo')
  const worktree = join(dirname(common), '.worktrees', `mac-checks-${sha.slice(0, 7)}`)
  const reports = mkdtempSync(join(tmpdir(), 'mac-checks-'))
  let tests = 0
  try {
    must(['git', 'worktree', 'add', '--detach', worktree, sha], root, 'making a clean copy')
    for (const step of config.steps) tests += await runStep(step, worktree, reports)
    // A step that rewrote a tracked file tested something else than the commit.
    const dirty = must(['git', 'status', '--porcelain', '--untracked-files=no'], worktree, 'git status')
    if (dirty !== '') refuse(`the checks changed tracked files:\n${dirty}`)
  } finally {
    run(['git', 'worktree', 'remove', '--force', worktree], root)
    rmSync(reports, { recursive: true, force: true })
  }

  console.log(`\n${tests} tests passed.`)
  const before = lastStampedTests(repo, config.branch, config.account, root)
  if (testsDropped(tests, before)) refuse(`only ${tests} tests ran, the last stamped commit had ${before}`)
  if (dry) return console.log('Dry run: nothing pushed or stamped.')

  // The commit goes up first under a ref that starts no workflow, so the stamp is there when the branch's CI starts.
  const ref = `${STAMP_REF_PREFIX}${sha}`
  must(['git', 'push', '--quiet', 'origin', `${sha}:${ref}`], root, 'pushing the commit')
  try {
    const stamp = ['-f', 'state=success', '-f', `context=${STAMP_CONTEXT}`, '-f', `description=${describeStamp(tree, tests)}`]
    must(['gh', 'api', '--silent', '--method', 'POST', `repos/${repo}/statuses/${sha}`, ...stamp], root, 'stamping')
    must(['git', 'push', '--quiet', 'origin', `${sha}:refs/heads/${branch}`], root, 'pushing the branch')
  } finally {
    const removed = run(['git', 'push', '--quiet', 'origin', `:${ref}`], root)
    if (!removed.ok) console.warn(`${ref} is still on GitHub: ${removed.error}`)
  }
  console.log(`Stamped and pushed ${branch} (${sha.slice(0, 7)}).`)
}

if (import.meta.main) {
  const slot = process.env.MAC_STAMP_SLOT
  if (!slot) {
    console.error('Set MAC_STAMP_SLOT to the queue script for heavy jobs, or to "none".')
    process.exit(2)
  }
  if (slot !== 'none' && process.env.MAC_STAMP_IN_SLOT !== '1') {
    // The whole run waits once and keeps the slot, so waiting never counts against a step's time limit.
    const child = Bun.spawn([slot, `${basename(process.cwd())}: mac checks`, process.execPath, ...process.argv.slice(1)], {
      env: { ...process.env, MAC_STAMP_IN_SLOT: '1' },
      stdio: ['ignore', 'inherit', 'inherit'],
    })
    process.exit(await child.exited)
  }
  try {
    await main(process.argv.includes('--dry'))
  } catch (error) {
    if (!(error instanceof Refused)) throw error
    console.error(`\nNo stamp: ${error.message}`)
    process.exit(1)
  }
}
