import { build } from 'vite'

/**
 * Serves one of the test site's two builds, by the tab's `build` cookie: changing the cookie is a deploy, and tests can
 * run side by side. `keep` is an edge that still answers with the pages and data of the build it names.
 */
const VERSIONS = { a: 'title', b: 'name' } as const
type Build = keyof typeof VERSIONS

/** The site's files, by name: the first one the page needs is app.js. */
async function files(name: Build): Promise<Map<string, string>> {
  const made = await build({
    root: import.meta.dir,
    configFile: false,
    logLevel: 'error',
    base: `/assets/${name}/`,
    define: { BUILD: JSON.stringify(name), FIELD: JSON.stringify(VERSIONS[name]) },
    build: {
      write: false,
      rollupOptions: { input: `${import.meta.dir}/react.tsx`, output: { entryFileNames: 'app.js', chunkFileNames: '[name]-[hash].js' } },
    },
  })
  const { output } = (Array.isArray(made) ? made[0] : made) as { output: { fileName: string; code?: string }[] }
  return new Map(output.map((file) => [file.fileName, file.code ?? '']))
}

/** A second of silence, 8 kHz, 8 bits. */
export function silence(): Uint8Array<ArrayBuffer> {
  const wav = Buffer.alloc(8044, 128)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(8036, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24)
  wav.writeUInt32LE(8000, 28)
  wav.writeUInt16LE(1, 32)
  wav.writeUInt16LE(8, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(8000, 40)
  return new Uint8Array(wav)
}

export async function css(): Promise<string> {
  const files = ['dist/tokens.css', 'dist/tokens/themes/neutral.css', 'src/update/styles.css'].map((path) => Bun.file(path).text())
  return `${(await Promise.all(files)).join('\n')}\nbody{font-family:system-ui;background:var(--background);color:var(--foreground)}`
}

export async function updateSite(port: number) {
  const built = { a: await files('a'), b: await files('b') }
  const [sheet, wav] = [await css(), silence()]
  return Bun.serve({
    port,
    hostname: '127.0.0.1',
    fetch(request) {
      const { pathname } = new URL(request.url)
      const cookies = new Bun.CookieMap(request.headers.get('cookie') ?? '')
      const live = cookies.get('build') === 'b' ? 'b' : 'a'
      const kept = cookies.get('keep') === 'a' ? 'a' : live
      if (pathname === '/version.json') return Response.json({ version: live }, { headers: { 'cache-control': 'no-store' } })
      if (pathname === '/silence.wav') return new Response(wav, { headers: { 'content-type': 'audio/wav' } })
      if (pathname === '/update.css') return new Response(sheet, { headers: { 'content-type': 'text/css' } })
      const [, name, file] = /^\/assets\/([ab])\/(.+)$/.exec(pathname) ?? []
      if (name && file) {
        const code = built[name as Build].get(file)
        return new Response(code, { status: code === undefined ? 404 : 200, headers: { 'content-type': 'text/javascript' } })
      }
      const id = /^\/api\/song\/(\w+)$/.exec(pathname)?.[1]
      if (id) return Response.json({ [VERSIONS[kept]]: { text: `Song ${id}, from ${kept}` } }, { headers: { 'x-app-version': kept } })
      return new Response(
        `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Update</title><link rel="stylesheet" href="/update.css"><div id="app"></div><script type="module" src="/assets/${kept}/app.js"></script></html>`,
        { headers: { 'content-type': 'text/html; charset=utf-8' } },
      )
    },
  })
}

if (import.meta.main) {
  const server = await updateSite(Number(process.env['PORT'] ?? 4403))
  console.log(`The update test site on ${server.url}`)
}
