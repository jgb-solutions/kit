import { hydrate } from 'svelte'
import Page from './Page.svelte'

hydrate(Page, { target: document.getElementById('root')!, props: JSON.parse(document.getElementById('props')!.textContent!) })
document.documentElement.toggleAttribute('data-ready', true)
