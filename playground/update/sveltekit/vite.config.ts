import adapter from '@sveltejs/adapter-bun'
import { sveltekit } from '@sveltejs/kit/vite'
import { defineConfig } from 'vite'

/** Built twice by serve.ts: build b's data has a renamed field, which build a's song page breaks on. */
const build = process.env['UPDATE_BUILD'] === 'b' ? 'b' : 'a'
export default defineConfig({
  define: { BUILD: JSON.stringify(build), FIELD: JSON.stringify(build === 'a' ? 'title' : 'name') },
  plugins: [sveltekit({ adapter: adapter({ out: `build/${build}` }), outDir: `.svelte-kit/${build}`, version: { name: build } })],
})
