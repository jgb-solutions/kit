import { useEffect } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { ReactPage } from './ReactPage'
import type { PageProps } from './site'

function Ready(props: PageProps) {
  useEffect(() => void document.documentElement.toggleAttribute('data-ready', true), [])
  return <ReactPage {...props} />
}
hydrateRoot(document.getElementById('root')!, <Ready {...JSON.parse(document.getElementById('props')!.textContent!)} />, {
  // A test fails on it (e2e/theme.spec.ts).
  onRecoverableError: (error) => reportError(error),
})
