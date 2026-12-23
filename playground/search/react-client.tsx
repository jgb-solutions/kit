import { hydrateRoot } from 'react-dom/client'
import { ReactPage } from './ReactPage'

hydrateRoot(document.getElementById('root')!, <ReactPage {...JSON.parse(document.getElementById('props')!.textContent!)} />, {
  // A test fails on it (e2e/search.spec.ts).
  onRecoverableError: (error) => reportError(error),
})
