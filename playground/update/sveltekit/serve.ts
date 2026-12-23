/** Builds the SvelteKit test site twice, and serves one of the two by the tab's `build` cookie, as ../page.ts does. */
import { join } from 'node:path'
import { css, silence } from '../page'

const here = import.meta.dir
const port = Number(process.env['PORT'] ?? 4404)
const ports = { a: port + 20, b: port + 21 }
const [sheet, wav] = [await css(), silence()]
const children: Bun.Subprocess[] = []
for (const build of ['a', 'b'] as const) {
  const made = Bun.spawnSync(['bunx', '--bun', 'vite', 'build', '--logLevel', 'error'], {
    cwd: here,
    env: { ...process.env, UPDATE_BUILD: build },
    stdout: 'inherit',
    stderr: 'inherit',
  })
  if (made.exitCode !== 0) process.exit(1)
  children.push(
    Bun.spawn(['bun', join(here, 'build', build)], {
      env: { ...process.env, PORT: String(ports[build]), HOST: '127.0.0.1', ORIGIN: `http://127.0.0.1:${port}` },
      stdout: 'ignore',
      stderr: 'inherit',
    }),
  )
}
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    for (const child of children) child.kill()
    process.exit()
  })

const isUp = (one: number) =>
  fetch(`http://127.0.0.1:${one}/`).then(
    () => true,
    () => false,
  )
while (!(await isUp(ports.a)) || !(await isUp(ports.b))) await Bun.sleep(100)

Bun.serve({
  port,
  hostname: '127.0.0.1',
  async fetch(request) {
    const { pathname, search } = new URL(request.url)
    if (pathname === '/silence.wav') return new Response(wav, { headers: { 'content-type': 'audio/wav' } })
    if (pathname === '/update.css') return new Response(sheet, { headers: { 'content-type': 'text/css' } })
    const cookies = new Bun.CookieMap(request.headers.get('cookie') ?? '')
    const live = cookies.get('build') === 'b' ? 'b' : 'a'
    const kept = cookies.get('keep') === 'a' && !pathname.endsWith('version.json') ? 'a' : live
    const from = async (build: 'a' | 'b') => {
      const answer = await fetch(`http://127.0.0.1:${ports[build]}${pathname}${search}`, { headers: request.headers })
      const headers = new Headers(answer.headers)
      headers.delete('content-encoding')
      headers.delete('content-length')
      return new Response(answer.body, { status: answer.status, headers })
    }
    // Old code files stay on a server for a while.
    const answer = await from(kept)
    return answer.status === 404 && pathname.includes('/immutable/') ? from(kept === 'a' ? 'b' : 'a') : answer
  },
})
