import type { ComponentProps } from 'react'
import type { Tone } from './display'
import { renderSlot, type RenderProp } from './render'

export type AlertProps = ComponentProps<'div'> & {
  tone?: Tone
  /** Read out at once (`role="alert"`). The default for `destructive`; other tones are announced politely. */
  urgent?: boolean
}
/**
 * A message that stays until it's dealt with: a banner at the top of a page or inside a card.
 * Compose it: an icon (with `data-icon`), AlertTitle, AlertDescription, AlertActions.
 */
export function Alert({ tone = 'neutral', urgent = tone === 'destructive', ...props }: AlertProps) {
  return <div role={urgent ? 'alert' : 'status'} {...props} data-slot="alert" data-tone={tone} />
}
export function AlertTitle({ render, ...props }: ComponentProps<'p'> & { render?: RenderProp }) {
  return renderSlot(render, 'p', { ...props, 'data-slot': 'alert-title' })
}
export function AlertDescription(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="alert-description" />
}
export function AlertActions(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="alert-actions" />
}

/**
 * An empty state: a picture, a title, one sentence, one action. For a first time ("nothing saved
 * yet"), for no results (say what was searched) and for an error (offer to try again).
 */
export function Empty(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="empty" />
}
/** The app's own picture or icon. Decorative: the title says it. */
export function EmptyMedia(props: ComponentProps<'div'>) {
  return <div aria-hidden="true" {...props} data-slot="empty-media" />
}
export function EmptyTitle({ render, ...props }: ComponentProps<'h2'> & { render?: RenderProp }) {
  return renderSlot(render, 'h2', { ...props, 'data-slot': 'empty-title' })
}
export function EmptyDescription(props: ComponentProps<'p'>) {
  return <p {...props} data-slot="empty-description" />
}
export function EmptyActions(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="empty-actions" />
}

/** A grey block in the shape of what's coming. Size it with your own class; screen readers skip it. */
export function Skeleton(props: ComponentProps<'span'>) {
  return <span aria-hidden="true" {...props} data-slot="skeleton" />
}

export type SpinnerProps = Omit<ComponentProps<'span'>, 'children'> & {
  /** What is loading, for screen readers. Pass your language's word (`uiText.loading`). */
  label?: string
}
/** A small spinner for an action in progress. Page content uses skeletons, not this. */
export function Spinner({ label = 'Loading', ...props }: SpinnerProps) {
  return <span role="status" aria-label={label} {...props} data-slot="spinner" />
}
