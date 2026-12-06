import type { ComponentProps, ReactNode } from 'react'
import { renderSlot, type RenderProp } from './render'

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'link' | 'destructive' | 'destructive-solid'
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm'

export type ButtonProps = Omit<ComponentProps<'button'>, 'children'> & {
  /**
   * `destructive` is an outline, so delete never looks like the main action, whatever the brand
   * colour. `destructive-solid` is for the confirming button of a confirm dialog only.
   */
  variant?: ButtonVariant
  size?: ButtonSize
  /** The action is running: a spinner shows, the width stays, and presses are ignored. */
  busy?: boolean
  /** Draw it as another element, usually a link: `render={<a href="/docs" />}`. */
  render?: RenderProp
  children?: ReactNode
}

/**
 * A button. A real `<button type="button">` unless `render` says otherwise. An icon-only button
 * (`size="icon"`) needs an `aria-label`. Icons inside take `data-icon` and are sized by the stylesheet.
 */
export function Button({ variant = 'primary', size = 'md', busy = false, render, disabled, children, ...props }: ButtonProps) {
  const off = disabled || busy
  return renderSlot(render, 'button', {
    ...(render ? { 'aria-disabled': off || undefined } : { type: 'button', disabled: off }),
    ...props,
    'data-slot': 'button',
    'data-variant': variant,
    'data-size': size,
    // Only when busy: a part that draws itself as this button (a dialog's Close with an action) sets its own.
    ...(busy ? { 'data-busy': '', 'aria-busy': true } : {}),
    children: (
      <>
        <span data-slot="button-label">{children}</span>
        {busy && <span data-slot="spinner" data-inside="" aria-hidden="true" />}
      </>
    ),
  })
}
