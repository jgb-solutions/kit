/**
 * Serves the built showcase (showcase/dist) the way the static host will: folders answer with their
 * index.html, an unknown address gets 404.html with status 404, and the rules in `_headers` are
 * applied, so the tests run under the real Content-Security-Policy. `bun run showcase`
 * (http://localhost:4402), after `bun run build:showcase`.
 */
const ROOT = `${import.meta.dir}/dist`

type Rule = { pattern: string; set: [name: string, value: string][]; detach: string[] }
/** The `_headers` format: a path line, then indented `Name: value` lines; `! Name` drops what an earlier rule set. */
function parseHeaders(text: string): Rule[] {
  const rules: Rule[] = []
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (!/^\s/.test(line)) {
      rules.push({ pattern: line.trim(), set: [], detach: [] })
      continue
    }
    const rule = rules.at(-1)
    if (!rule) continue
    const entry = line.trim()
    if (entry.startsWith('! ')) rule.detach.push(entry.slice(2).trim().toLowerCase())
    else rule.set.push([entry.slice(0, entry.indexOf(':')).trim(), entry.slice(entry.indexOf(':') + 1).trim()])
  }
  return rules
}
const matches = (pattern: string, path: string) =>
  pattern.includes('*')
    ? path.startsWith(pattern.slice(0, pattern.indexOf('*'))) && path.endsWith(pattern.slice(pattern.indexOf('*') + 1))
    : pattern === path

const rules = parseHeaders(await Bun.file(`${ROOT}/_headers`).text())
/** Every matching rule, in file order; the same header twice is joined with a comma, as the host does. */
function headersFor(path: string): Headers {
  const headers = new Map<string, string>()
  for (const rule of rules) {
    if (!matches(rule.pattern, path)) continue
    for (const name of rule.detach) headers.delete(name)
    for (const [name, value] of rule.set)
      headers.set(name.toLowerCase(), headers.has(name.toLowerCase()) ? `${headers.get(name.toLowerCase())}, ${value}` : value)
  }
  return new Headers([...headers])
}

const port = Number(Bun.env.PORT ?? 4402)
Bun.serve({
  port,
  hostname: '127.0.0.1',
  async fetch(request) {
    const { pathname } = new URL(request.url)
    // No way out of the folder, and no dot-files (the _headers file itself is not served).
    if (pathname.includes('..') || pathname.split('/').some((part) => part.startsWith('.') || part === '_headers'))
      return new Response('Not found', { status: 404 })
    const headers = headersFor(pathname)
    const file = Bun.file(`${ROOT}${pathname.endsWith('/') ? `${pathname}index.html` : pathname}`)
    if (await file.exists()) return new Response(file, { headers })
    // A folder asked for without its slash goes to the slash, as the host does.
    if (await Bun.file(`${ROOT}${pathname}/index.html`).exists()) return Response.redirect(`${pathname}/`, 308)
    headers.set('content-type', 'text/html; charset=utf-8')
    return new Response(Bun.file(`${ROOT}/404.html`), { status: 404, headers })
  },
})
console.log(`Showcase on http://127.0.0.1:${port}/`)
