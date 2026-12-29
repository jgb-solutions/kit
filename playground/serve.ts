/**
 * The playground: every component with sample data, for development, screenshots and the E2E tests.
 * `bun run playground` (http://localhost:4400). Bun bundles the pages, their TSX and their CSS itself.
 * /account shows kit/account; /account-native shows kit/account/native on react-native-web (bundled
 * here, with `react-native` resolved to `react-native-web`, as Expo's web build does). /ui shows kit/ui
 * on kit/tokens, in every theme.
 */
import type { BunPlugin } from 'bun'
import { dirname, resolve } from 'node:path'
import page from './index.html'
import account from './account.html'
import ui from './ui.html'
import adminNext from './admin-next.html'
import overlays from './overlays.html'
import { searchPage } from './search/page'
import { themePage } from './theme/page'

const reactNativeWeb: BunPlugin = {
  name: 'react-native-web',
  setup(build) {
    build.onResolve({ filter: /^react-native$/ }, () => ({ path: Bun.resolveSync('react-native-web', import.meta.dir) }))
    // react-native-svg's web build looks up bundled image assets, which the playground has none of.
    build.onResolve({ filter: /^@react-native\/assets-registry\/registry$/ }, () => ({ path: 'registry', namespace: 'no-assets' }))
    build.onLoad({ filter: /.*/, namespace: 'no-assets' }, () => ({
      contents: 'export const getAssetByID = () => undefined',
      loader: 'js',
    }))
    // Platform files, as Metro and Expo's web build pick them: `./Thing` is `./Thing.web.js` when one exists (react-native-svg).
    build.onResolve({ filter: /^\.\.?\// }, async (args) => {
      if (!args.importer.includes('/node_modules/react-native-svg/')) return undefined
      const web = `${resolve(dirname(args.importer), args.path)}.web.js`
      return (await Bun.file(web).exists()) ? { path: web } : undefined
    })
  },
}
const native = await Bun.build({
  entrypoints: [`${import.meta.dir}/account-native.tsx`],
  target: 'browser',
  plugins: [reactNativeWeb],
  define: { 'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'development'), __DEV__: 'false' },
})
if (!native.success) {
  for (const log of native.logs) console.error(log)
  process.exit(1)
}
const nativeJs = await native.outputs[0]!.text()
const nativeHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>kit/account/native playground</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&family=Figtree:wght@400;500;600;700;800&display=swap">
<style>html,body,#root{height:100%;margin:0;display:flex;flex-direction:column}#root{flex:1}</style></head>
<body><div id="root"></div><script type="module" src="/account-native.js"></script></body></html>`

const products = await Bun.build({
  entrypoints: [`${import.meta.dir}/products-native.tsx`],
  target: 'browser',
  plugins: [reactNativeWeb],
  define: { 'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'development'), __DEV__: 'false' },
})
if (!products.success) {
  for (const log of products.logs) console.error(log)
  process.exit(1)
}
const productsJs = await products.outputs[0]!.text()
const productsHtml = nativeHtml
  .replace('kit/account/native playground', 'kit/products/native playground')
  .replace('/account-native.js', '/products-native.js')

const search = await searchPage()
const theme = await themePage()
const port = Number(process.env.PORT ?? 4400)
Bun.serve({
  port,
  hostname: '127.0.0.1',
  routes: {
    '/': page,
    '/account': account,
    '/ui': ui,
    '/overlays': overlays,
    '/admin-next': adminNext,
    '/search': search,
    '/search-js/*': search,
    '/search-react': search,
    '/search-react-js/*': search,
    '/api/suggest': search,
    '/theme': theme,
    '/theme.js': theme,
    '/theme-react': theme,
    '/theme-react.js': theme,
    '/account-native': () => new Response(nativeHtml, { headers: { 'content-type': 'text/html; charset=utf-8' } }),
    '/products-native': () => new Response(productsHtml, { headers: { 'content-type': 'text/html; charset=utf-8' } }),
    '/products-native.js': () => new Response(productsJs, { headers: { 'content-type': 'text/javascript; charset=utf-8' } }),
    '/account-native.js': () => new Response(nativeJs, { headers: { 'content-type': 'text/javascript; charset=utf-8' } }),
  },
  development: process.env.NODE_ENV !== 'production',
})
console.log(
  `Playground on http://127.0.0.1:${port}/ (kit/account: /account, /account-native; kit/ui: /ui, /overlays; new admin: /admin-next; kit/search: /search, /search-react; kit/theme: /theme, /theme-react)`,
)
