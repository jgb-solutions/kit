import type { BunPlugin } from 'bun'
import { compile } from 'svelte/compiler'

/** Lets Bun bundle .svelte files, for the browser or for a server: the playground, the size check and the tests. */
export const sveltePlugin = (generate: 'client' | 'server'): BunPlugin => ({
  name: 'svelte',
  setup(build) {
    build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const { js, warnings } = compile(await Bun.file(path).text(), { filename: path, generate, dev: false, runes: true })
      for (const warning of warnings) console.warn(`${path}: ${warning.message}`)
      return { contents: js.code, loader: 'js' }
    })
  },
})
