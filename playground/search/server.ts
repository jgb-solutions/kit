import { render } from 'svelte/server'
import Page, { type PageProps } from './Page.svelte'

export const renderPage = (props: PageProps) => render(Page, { props })
