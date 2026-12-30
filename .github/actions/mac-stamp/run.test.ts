import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { countBunTests, countPlaywrightTests, repoFromRemote } from './run.ts'

test('bun test’s summary, alone or behind a task runner’s prefix', () => {
  expect(countBunTests('\x1b[32m 12 pass\x1b[0m\n 0 fail\n')).toEqual({ passed: 12, failed: 0 })
  expect(countBunTests('@app/core:test | 675 pass\n@app/web:test | 973 pass\n@app/web:test | 1 fail\n')).toEqual({
    passed: 1648,
    failed: 1,
  })
  expect(countBunTests('no tests here')).toBeNull()
})

test('Playwright’s report: a flaky test counts as failed', () => {
  expect(countPlaywrightTests('{"stats":{"expected":205,"unexpected":0,"flaky":1,"skipped":2}}')).toEqual({ passed: 205, failed: 1 })
  expect(countPlaywrightTests('{"stats":{}}')).toBeNull()
  expect(countPlaywrightTests('{}')).toBeNull()
})

test('the repo’s name from its remote', () => {
  expect(repoFromRemote('git@github.com:some-org/some.repo.git')).toBe('some-org/some.repo')
  expect(repoFromRemote('https://github.com/some-org/some-repo')).toBe('some-org/some-repo')
  expect(repoFromRemote('git@example.com:a/b.git')).toBeNull()
})

/** The whole run against a throwaway "GitHub": a bare repo, and stand-ins for `gh` and the secret scanner. */
describe('a whole run', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'mac-stamp-test-')))
  const [bin, remote, work, log] = [join(root, 'bin'), join(root, 'remote.git'), join(root, 'work'), join(root, 'gh.log')]
  const env = {
    PATH: `${bin}:${process.env.PATH ?? ''}`,
    HOME: root,
    TMPDIR: root,
    MAC_STAMP_SLOT: 'none',
    GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
  }
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(['git', ...args], { cwd: work, env })
    if (result.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr.toString()}`)
    return result.stdout.toString().trim()
  }
  const checks = (...args: string[]) => {
    rmSync(log, { force: true })
    const result = Bun.spawnSync([process.execPath, join(import.meta.dir, 'run.ts'), ...args], { cwd: work, env })
    return {
      code: result.exitCode,
      text: result.stdout.toString() + result.stderr.toString(),
      stamps: existsSync(log) ? readFileSync(log, 'utf8') : '',
    }
  }
  const commit = (file: string, content: string) => {
    mkdirSync(join(work, file, '..'), { recursive: true })
    writeFileSync(join(work, file), content)
    git('add', '-A')
    git('commit', '-qm', file)
  }
  const onRemote = (ref: string) => git('ls-remote', 'origin', ref).split('\t')[0]
  const passing = "import { expect, test } from 'bun:test'\ntest('a', () => expect(1).toBe(1))\n"

  beforeAll(() => {
    mkdirSync(bin)
    mkdirSync(work)
    const script = (name: string, body: string) => {
      writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`)
      chmodSync(join(bin, name), 0o755)
    }
    script('ggshield', 'exit 0')
    script('gh', `case "$*" in *"api user"*) echo owner;; *POST*) echo "$*" >> '${log}';; *) echo '[]';; esac`)
    writeFileSync(
      env.GIT_CONFIG_GLOBAL,
      `[user]\nname = t\nemail = t@example.com\n[init]\ndefaultBranch = main\n[url "${remote}"]\ninsteadOf = git@github.com:some-org/app.git\n`,
    )
    Bun.spawnSync(['git', 'init', '-q', '--bare', remote], { env })
    git('init', '-q')
    git('remote', 'add', 'origin', 'git@github.com:some-org/app.git')
    const step = { label: 'unit tests', command: [process.execPath, 'test'], tests: 'bun' }
    commit('.github/mac-stamp.json', JSON.stringify({ account: 'owner', steps: [step] }))
    commit('.gitignore', 'local.txt\n.worktrees/\n')
    commit('a.test.ts', passing)
    git('push', '-q', 'origin', 'main')
    git('checkout', '-qb', 'feat/x')
  })
  afterAll(() => rmSync(root, { recursive: true, force: true }))

  test('stamps and pushes a commit whose checks pass, and cleans up', () => {
    commit('src/chart.ts', 'export const a = 1\n')
    const sha = git('rev-parse', 'HEAD')
    const run = checks()
    expect(run.text).toContain('Stamped and pushed feat/x')
    expect(run.code).toBe(0)
    expect(run.stamps).toContain(`repos/some-org/app/statuses/${sha}`)
    expect(run.stamps).toContain(`description=tree=${git('rev-parse', 'HEAD^{tree}')} tests=1`)
    expect(onRemote('refs/heads/feat/x')).toBe(sha)
    expect(onRemote(`refs/mac-checks/${sha}`)).toBe('')
    expect(git('worktree', 'list').split('\n')).toHaveLength(1)
  })

  const refused = (run: { code: number; stamps: string }, before: string | undefined) => {
    expect(run.code).toBe(1)
    expect(run.stamps).toBe('')
    expect(onRemote('refs/heads/feat/x')).toBe(before ?? '')
    expect(git('worktree', 'list').split('\n')).toHaveLength(1)
  }

  test('no stamp for uncommitted work, a sensitive path, or a test that only passes with a file that isn\u2019t committed', () => {
    const before = onRemote('refs/heads/feat/x')
    writeFileSync(join(work, 'new.ts'), '')
    refused(checks(), before)
    rmSync(join(work, 'new.ts'))

    commit('src/auth.ts', 'export const a = 1\n')
    refused(checks(), before)
    git('reset', '-q', '--hard', 'HEAD~1')

    writeFileSync(join(work, 'local.txt'), 'only here')
    commit(
      'b.test.ts',
      "import { expect, test } from 'bun:test'\ntest('b', async () => expect(await Bun.file('local.txt').exists()).toBe(true))\n",
    )
    const run = checks()
    expect(run.text).toContain('unit tests failed')
    refused(run, before)
    git('reset', '-q', '--hard', 'HEAD~1')
  })

  test('a dry run checks everything and sends nothing', () => {
    commit('src/other.ts', 'export const a = 1\n')
    const before = onRemote('refs/heads/feat/x')
    const run = checks('--dry')
    expect(run.text).toContain('Dry run')
    expect(run.code).toBe(0)
    expect(run.stamps).toBe('')
    expect(onRemote('refs/heads/feat/x')).toBe(before ?? '')
  })
})
