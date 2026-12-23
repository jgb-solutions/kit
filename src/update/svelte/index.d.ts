import type { Component } from 'svelte'
import type { Updates } from '../../update'
import type { UpdateNoteProps } from './props'

export type { UpdateNoteProps } from './props'

/** The note, once in the root layout. Also starts looking for new versions. Its look: `kit/update.css`, or your own. */
export declare const UpdateNote: Component<UpdateNoteProps>

interface Place {
  url: URL
}
interface Change {
  from: Place | null
  to: Place | null
  willUnload: boolean
}

/** Connects SvelteKit, in the root layout's script: pass its own functions, and its `updated`. */
export declare function connectNavigation(
  updates: Updates,
  kit: {
    beforeNavigate: (callback: (navigation: Change) => void) => void
    onNavigate: (callback: (navigation: Omit<Change, 'willUnload'>) => Promise<void> | void) => void
    afterNavigate: (callback: (navigation: Omit<Change, 'willUnload'>) => void) => void
    goto: (url: URL, options: { replaceState: boolean; noScroll: boolean; keepFocus: boolean }) => Promise<void>
    navigating: { readonly to: Place | null }
    updated: { readonly current: boolean; check: () => Promise<boolean> }
  },
): void

/**
 * For `handleError` in `hooks.client.ts`, on unexpected errors: `if (await pageBroke(updates, event.url)) return`, before
 * the error is reported. True when a new version is the answer.
 */
export declare function pageBroke(updates: Updates, url: URL | null | undefined): Promise<boolean>
