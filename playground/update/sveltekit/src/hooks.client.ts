import { pageBroke } from '../../../../src/update/svelte/index.js'
import { site } from './lib/site'

/** The error page shows only when a new version isn't the answer. */
export async function handleError({ kind, event }: { kind: string; event: { url: URL } }) {
  if (kind === 'unknown') await pageBroke(site, event.url)
}
