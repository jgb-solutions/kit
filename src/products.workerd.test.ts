/**
 * fetchProducts on workerd, the runtime of Cloudflare Workers, with a compatibility date from before
 * 2026-12-22: those Workers refuse `redirect: 'error'` before anything is sent. Nothing goes on the
 * network: every request of the Worker goes to a second one, which plays the feed.
 */
import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The path of the program. The package has no types, so it isn't imported. */
const { default: workerd }: { default: string } = require('workerd')

const APP = `
import { fetchProducts, PRODUCTS_FEED_URL } from ${JSON.stringify(join(import.meta.dir, 'products.ts'))}

const failure = (run) => run.then(() => 'no error', (error) => String(error))
const check = (name, value, wanted) => {
  if (!wanted.test(value)) throw new Error(name + ': ' + value)
}

export default {
  async test() {
    // The reason for this test: if Workers with this date ever accept 'error', it no longer proves anything.
    check('redirect error', await failure(fetch(PRODUCTS_FEED_URL, { redirect: 'error' })), /redirect/i)
    check('the feed', JSON.stringify((await fetchProducts()).map((product) => product.id)), /^\\["one"\\]$/)
    check('a redirect', await failure(fetchProducts({ url: 'https://moved.example.com/' })), /HTTP 302/)
  },
}
`

// elsewhere.example.com would answer with a good feed, so a redirect that is followed fails the test.
const FEED = `
const product = {
  id: 'one', name: 'One', tagline: 'A product', url: 'https://one.example.com/', kind: 'web-app', category: 'Tools',
  icon: 'https://one.example.com/icon.svg', app: null,
}
export default {
  fetch(request) {
    if (new URL(request.url).hostname === 'moved.example.com') return Response.redirect('https://elsewhere.example.com/', 302)
    return Response.json({ version: 1, products: [product] })
  },
}
`

const CONFIG = `
using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "app", worker = (
      modules = [(name = "app.js", esModule = embed "app.js")],
      compatibilityDate = "2026-12-01",
      globalOutbound = "feed",
    )),
    (name = "feed", worker = (
      modules = [(name = "feed.js", esModule = embed "feed.js")],
      compatibilityDate = "2026-12-01",
    )),
  ],
);
`

test('fetchProducts works on Workers before 2026-12-22, and refuses a redirect there', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'kit-workerd-'))
  try {
    await Bun.write(join(folder, 'app.src.js'), APP)
    const built = await Bun.build({ entrypoints: [join(folder, 'app.src.js')], target: 'browser' })
    await Bun.write(join(folder, 'app.js'), built.outputs[0]!)
    await Bun.write(join(folder, 'feed.js'), FEED)
    await Bun.write(join(folder, 'config.capnp'), CONFIG)
    const run = Bun.spawn([workerd, 'test', join(folder, 'config.capnp')], { stdout: 'pipe', stderr: 'pipe' })
    const [out, err, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited])
    expect({ code, log: code === 0 ? '' : out + err }).toEqual({ code: 0, log: '' })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}, 30_000)
