/**
 * /search: the Svelte search box, rendered by the server and then hydrated, as a SvelteKit site does. /search-react:
 * the same page with React's.
 * `?theme=`, `?scheme=`, `?lang=fr|es`, `?q=`, `?plain` (one kind of result), `?follow` (a results page), `?nojs`.
 */
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { sveltePlugin } from '../../scripts/svelte-plugin'
import { scaleCss, themeCss } from '../../src/tokens'
import { lookOf, LOOKS } from '../ui-themes'
import { answer } from './data'
import type { PageProps } from './ReactPage'
import { renderReact } from './react-server'

const root = `${import.meta.dir}/../..`

async function bundle(generate: 'client' | 'server', entry: string) {
  const result = await Bun.build({
    entrypoints: [`${import.meta.dir}/${entry}`],
    target: generate === 'client' ? 'browser' : 'bun',
    conditions: ['svelte', ...(generate === 'client' ? ['browser'] : [])],
    // The pop-up is a file of its own, as in an app.
    splitting: generate === 'client',
    minify: generate === 'client',
    // Below node_modules: the server's build finds nothing outside itself, but the folder is ignored by git.
    outdir: mkdtempSync(join(root, 'node_modules/.playground-')),
    plugins: [sveltePlugin(generate)],
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  if (!result.success) throw new AggregateError(result.logs, 'The search page did not build')
  return result.outputs
}

export async function searchPage() {
  const files = async (entry: string) => new Map((await bundle('client', entry)).map((file) => [file.path.split('/').pop()!, file]))
  const svelte = await files('client.ts')
  const react = await files('react-client.tsx')
  const [server] = await bundle('server', 'server.ts')
  const { renderPage } = (await import(server!.path)) as { renderPage: (props: object) => { head: string; body: string } }
  const css = await Promise.all(
    [`${root}/src/search/styles.css`, `${root}/playground/ui.css`, `${root}/playground/search/page.css`].map((path) =>
      Bun.file(path).text(),
    ),
  )

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    if (url.pathname === '/api/suggest') {
      const found = await answer(url.searchParams.get('q') ?? '')
      return found ? Response.json(found) : new Response('Down', { status: 503 })
    }
    const name = url.pathname.split('/').pop()!
    const inReact = url.pathname.startsWith('/search-react')
    const file = (inReact ? react : svelte).get(name)
    if (file) return new Response(file, { headers: { 'content-type': 'text/javascript; charset=utf-8' } })
    const asked = url.searchParams
    const look = LOOKS[lookOf(asked.get('theme'))]
    const scheme = asked.get('scheme')
    const props: PageProps = {
      language: asked.get('lang') === 'fr' ? 'fr' : asked.get('lang') === 'es' ? 'es' : 'en',
      query: asked.get('q') ?? '',
      plain: asked.has('plain'),
      follow: asked.has('follow'),
    }
    const { body, head } = inReact ? { body: renderReact(props), head: '' } : renderPage(props)
    const script = asked.has('nojs')
      ? ''
      : inReact
        ? '<script type="module" src="/search-react-js/react-client.js"></script>'
        : '<script type="module" src="/search-js/client.js"></script>'
    const html = `<!doctype html><html lang="${props.language}"${scheme === 'dark' || scheme === 'light' ? ` data-theme="${scheme}"` : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>kit/search playground</title>
<style>${[scaleCss(), themeCss(look.theme), look.skin ?? '', ...css].join('\n')}</style>${head}</head>
<body><div id="root">${body}</div><script type="application/json" id="props">${JSON.stringify(props).replaceAll('<', '\\u003c')}</script>${script}</body></html>`
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
  }
}
