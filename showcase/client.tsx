import { hydrateRoot } from 'react-dom/client'
import { App } from './app'
import type { PageId } from './site'

/** The showcase comes alive: the HTML is already there, built in the default theme. */
const root = document.getElementById('root')!
hydrateRoot(root, <App page={root.dataset.page as PageId | 'not-found'} version={root.dataset.version ?? ''} />)
