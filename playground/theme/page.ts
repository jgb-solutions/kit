/**
 * /theme and /theme-react: the light, dark and device switch, in a page that is the same for everyone, as a cache keeps
 * it. Its policy allows one inline script, by its hash. `?lang=fr|es`.
 */
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { sveltePlugin } from '../../scripts/svelte-plugin'
import { neutralTheme, scaleCss, themeCss } from '../../src/tokens'
import { ReactPage } from './ReactPage'
import { site, type PageProps } from './site'

const root = `${import.meta.dir}/../..`
const sha256 = (text: string) => `'sha256-${new Bun.CryptoHasher('sha256').update(text).digest('base64')}'`

async function bundle(generate: 'client' | 'server', entry: string) {
  const result = await Bun.build({
    entrypoints: [`${import.meta.dir}/${entry}`],
    target: generate === 'client' ? 'browser' : 'bun',
    conditions: ['svelte', ...(generate === 'client' ? ['browser'] : [])],
    // Below node_modules: the server's build finds nothing outside itself, but the folder is ignored by git.
    outdir: mkdtempSync(join(root, 'node_modules/.playground-')),
    plugins: [sveltePlugin(generate)],
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  if (!result.success) throw new AggregateError(result.logs, 'The theme page did not build')
  return result.outputs[0]!
}

export async function themePage() {
  const scripts = { svelte: await bundle('client', 'client.ts'), react: await bundle('client', 'react-client.tsx') }
  const { renderPage } = (await import((await bundle('server', 'server.ts')).path)) as {
    renderPage: (props: PageProps) => { body: string }
  }
  const css = [
    scaleCss(),
    themeCss(neutralTheme),
    await Bun.file(`${root}/src/theme/styles.css`).text(),
    'body{margin:0;padding:1.5rem;background:var(--background);color:var(--foreground);font-family:var(--font-body)}',
  ].join('\n')

  return (request: Request): Response => {
    const url = new URL(request.url)
    const kind = url.pathname.startsWith('/theme-react') ? 'react' : 'svelte'
    if (url.pathname.endsWith('.js')) return new Response(scripts[kind], { headers: { 'content-type': 'text/javascript' } })
    const lang = url.searchParams.get('lang')
    const props: PageProps = { language: lang === 'fr' || lang === 'es' ? lang : 'en' }
    const body = kind === 'react' ? renderToString(createElement(ReactPage, props)) : renderPage(props).body
    return new Response(
      `<!doctype html><html lang="${props.language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>kit/theme playground</title>
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
<script>${site.script}</script><style>${css}</style></head>
<body><div id="root">${body}</div><script type="application/json" id="props">${JSON.stringify(props)}</script><script type="module" src="${url.pathname}.js"></script></body></html>`,
      {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': `default-src 'none'; script-src 'self' ${sha256(site.script)}; style-src 'unsafe-inline'`,
        },
      },
    )
  }
}
