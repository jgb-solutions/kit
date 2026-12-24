import { render } from 'svelte/server'
import Page from './Page.svelte'
import type { PageProps } from './site'

export const renderPage = (props: PageProps) => render(Page, { props })
