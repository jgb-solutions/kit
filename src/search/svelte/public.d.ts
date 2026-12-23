import type { Component, ComponentConstructorOptions, SvelteComponent } from 'svelte'
import type { SearchBoxProps } from './props'

export type { SearchBoxProps, SearchMoment } from './props'

type Exports = {
  /** Puts the cursor in the box, without scrolling the page to it. */
  focus: () => void
}

/** The search box (kit/search) for Svelte 5: see the README. Typed as Svelte's own tools type a generic component. */
export declare const SearchBox: {
  new <Row, Extra = undefined>(
    options: ComponentConstructorOptions<SearchBoxProps<Row, Extra>>,
  ): SvelteComponent<SearchBoxProps<Row, Extra>> & Exports
  <Row, Extra = undefined>(internal: unknown, props: SearchBoxProps<Row, Extra>): ReturnType<Component<SearchBoxProps<Row, Extra>, Exports>>
}
