import { cloneElement, createElement, type ReactElement, type ReactNode } from 'react'

/** An element to draw a component as: `<Button render={<a href="/docs" />}>`. It keeps its own meaning (a link stays a link). */
export type RenderProp = ReactElement<Record<string, unknown>>

/** Class names joined, empty ones dropped. The kit's components carry no classes of their own: this only passes yours on. */
export function cx(...names: (string | false | null | undefined)[]): string | undefined {
  return names.filter(Boolean).join(' ') || undefined
}

/**
 * Draws `tag` with `props`, or the `render` element with `props` laid over its own (the component's
 * `data-slot` and state always win; class names are joined; its own children are kept when the
 * component has none).
 */
export function renderSlot(
  render: RenderProp | undefined,
  tag: string,
  props: Record<string, unknown> & { children?: ReactNode },
): ReactElement {
  if (!render) return createElement(tag, props)
  const own = render.props
  return cloneElement(render, {
    ...own,
    ...props,
    className: cx(own.className as string | undefined, props.className as string | undefined),
    children: props.children ?? (own.children as ReactNode),
  })
}
