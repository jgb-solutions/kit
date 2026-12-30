import { expect, test } from 'bun:test'
import { decideFromGitHub, type Get } from './decide.ts'
import { describeStamp } from './policy.ts'

const [HEAD, TIP, MERGE, TREE] = ['a', 'b', 'c', 'd'].map((letter) => letter.repeat(40)) as [string, string, string, string]
const content = Buffer.from(JSON.stringify({ account: 'owner', steps: [{ label: 't', command: ['t'], tests: 'bun' }] })).toString('base64')
const stamps = [{ id: 1, context: 'mac/checks', state: 'success', description: describeStamp(TREE, 9), creator: { login: 'owner' } }]
const changes = { status: 'ahead', files: [{ filename: 'src/a.svelte' }] }

const answers = {
  'git/ref/heads/main': { object: { sha: TIP } },
  // Only the branch's own copy of the config is ever read.
  [`contents/.github/mac-stamp.json?ref=${TIP}`]: { content },
  [`git/commits/${HEAD}`]: { sha: HEAD, tree: { sha: TREE }, parents: [{ sha: TIP }] },
  [`git/commits/${MERGE}`]: { sha: MERGE, tree: { sha: TREE }, parents: [{ sha: TIP }, { sha: HEAD }] },
  [`compare/${TIP}...${HEAD}`]: changes,
  [`compare/${TIP}...${MERGE}`]: changes,
  [`commits/${HEAD}/statuses?per_page=100`]: stamps,
}
const get =
  (over: Record<string, unknown> = {}): Get =>
  async (path) => {
    const all: Record<string, unknown> = { ...answers, ...over }
    if (!(path in all)) throw new Error(`not expected: ${path}`)
    return all[path]
  }
const pull = { pull_request: { head: { sha: HEAD }, base: { ref: 'main', sha: 'an older commit' } } }
const push = { ref: 'refs/heads/main', before: TIP, after: MERGE }

test('a stamped pull request, and its merge', async () => {
  expect(await decideFromGitHub('pull_request', pull, get())).toMatchObject({ stamped: true, sha: HEAD })
  expect(await decideFromGitHub('push', push, get())).toMatchObject({ stamped: true, sha: HEAD })
})

test('not stamped', async () => {
  const stamped = async (name: string, event: object, over: Record<string, unknown> = {}) =>
    (await decideFromGitHub(name, event, get(over))).stamped
  const compare = `compare/${TIP}...${HEAD}`
  expect(await stamped('pull_request', pull, { [compare]: { ...changes, status: 'diverged' } })).toBe(false)
  // The old name of a moved file counts too.
  expect(
    await stamped('pull_request', pull, {
      [compare]: { status: 'ahead', files: [{ filename: 'src/a.ts', previous_filename: 'src/auth.ts' }] },
    }),
  ).toBe(false)
  expect(
    await stamped('push', push, {
      [`git/commits/${MERGE}`]: { sha: MERGE, tree: { sha: 'e'.repeat(40) }, parents: [{ sha: TIP }, { sha: HEAD }] },
    }),
  ).toBe(false)
  expect(await stamped('push', push, { [`git/commits/${MERGE}`]: { sha: MERGE, tree: { sha: TREE }, parents: [{ sha: TIP }] } })).toBe(
    false,
  )
  expect(await stamped('push', { ...push, before: 'f'.repeat(40) })).toBe(false)
  expect(await stamped('push', { ...push, ref: 'refs/heads/other' })).toBe(false)
  expect(await stamped('schedule', {})).toBe(false)
  expect(await stamped('workflow_dispatch', {})).toBe(false)
})

test('a missing answer or config throws, which the program reports as not stamped', async () => {
  expect(decideFromGitHub('pull_request', pull, get({ [`compare/${TIP}...${HEAD}`]: {} }))).rejects.toThrow()
  expect(decideFromGitHub('pull_request', {}, get())).rejects.toThrow()
})

test('the program: with no settings it answers "false" and doesn’t fail the job', async () => {
  const output = `${process.env.TMPDIR ?? '/tmp'}/mac-stamp-${process.pid}.txt`
  const run = Bun.spawnSync([process.execPath, `${import.meta.dir}/decide.ts`], {
    env: { PATH: process.env.PATH ?? '', GITHUB_OUTPUT: output },
  })
  expect(run.exitCode).toBe(0)
  expect(await Bun.file(output).text()).toStartWith('stamped=false\nsha=\nreason=couldn')
  await Bun.file(output).delete()
})
