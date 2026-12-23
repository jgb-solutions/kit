/** For `bun check`, which doesn't read .svelte files: svelte-check does (tsconfig.svelte.json). */
declare module '*.svelte' {
  import type { Component } from 'svelte'
  const component: Component<any>
  export type PageProps = { language: 'en' | 'fr' | 'es'; query: string; plain: boolean; follow: boolean }
  export default component
}
