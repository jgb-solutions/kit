import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { Button } from './button'
import { renderSlot, type RenderProp } from './render'

/**
 * Dialogs, confirm dialogs and drawers on the browser's own `<dialog>`, opened as a modal. The
 * browser does the hard parts itself: the rest of the page is inert, focus stays inside, Escape and
 * the phone's Back close it, and it draws above everything without a portal, so it still reads the
 * tokens of the theme it sits in. No behaviour library: these are part of `kit/ui` and of an app's
 * first load, so a dialog opens with no loading step.
 *
 *   const [open, setOpen] = useState(false)
 *   <Button onClick={() => setOpen(true)}>Rename</Button>
 *   <Dialog open={open} onOpenChange={setOpen}>
 *     <DialogHeader>
 *       <DialogTitle>Rename the list</DialogTitle>
 *     </DialogHeader>
 *     <DialogBody>…</DialogBody>
 *     <DialogFooter>
 *       <DialogClose>Cancel</DialogClose>
 *       <Button onClick={save}>Save</Button>
 *     </DialogFooter>
 *   </Dialog>
 *
 * What the kit adds to the element: an exit animation in every browser, a press outside to close
 * (Safari has no `closedby`), focus back to the button that opened it even where a click doesn't
 * focus buttons (Safari), and the title and description wired to the dialog's name.
 */

/** How a dialog can be left, besides its own buttons. */
export type DialogDismiss =
  /** Escape, the phone's Back, or a press outside it. */
  | 'any'
  /** Escape or the phone's Back. A press outside does nothing: for a decision. */
  | 'escape'
  /** Only its own buttons: while an action runs, or a form with unsaved changes. */
  | 'none'

/** Where focus goes when it closes: an element, or a function that finds one. */
export type FinalFocus = HTMLElement | null | (() => HTMLElement | null)

type Shared = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /**
   * Where focus goes when it closes. The browser already returns it to what was focused before; set
   * this when that element may be gone (a deleted row), or when the dialog was opened by a click on
   * a button in Safari, which doesn't focus buttons on click: `{...focusBackTo(anchor)}`.
   */
  finalFocus?: FinalFocus
}
type Own = Omit<ComponentProps<'dialog'>, 'open' | 'onClose' | 'onCancel' | 'role'>

export type DialogProps = Own &
  Shared & {
    /** `any` by default: Escape, the phone's Back, or a press outside. */
    dismiss?: DialogDismiss
  }
export type AlertDialogProps = Own &
  Shared & {
    /** `escape` by default: a press outside does nothing. `none` while its action runs. */
    dismiss?: Exclude<DialogDismiss, 'any'>
  }
export type DrawerProps = DialogProps & {
  /** The edge it slides from. `bottom` by default (a sheet); `end` for a side menu. */
  side?: 'start' | 'end' | 'top' | 'bottom'
}

type DialogParts = {
  titleId: string
  descriptionId: string
  /** A part says it is on the page; the returned function says it left. */
  register: () => () => void
  close: () => void
}
const DialogContext = /* @__PURE__ */ createContext<DialogParts | null>(null)

/** How long an exit may take before the dialog closes anyway: an animation that never ends must not trap anyone. */
const EXIT_CAP_MS = 500

/** The dialog's own running transitions (and its backdrop's) have ended. */
function settled(dialog: HTMLDialogElement): Promise<void> {
  if (typeof dialog.getAnimations !== 'function') return Promise.resolve()
  const running = dialog.getAnimations({ subtree: true }).filter((animation) => {
    const effect = animation.effect
    return effect instanceof KeyframeEffect && effect.target === dialog
  })
  if (running.length === 0) return Promise.resolve()
  return Promise.race([
    Promise.allSettled(running.map((animation) => animation.finished)).then(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, EXIT_CAP_MS)),
  ])
}

function Modal({
  slot,
  role,
  side,
  open,
  onOpenChange,
  dismiss,
  finalFocus,
  children,
  onPointerDown,
  onPointerUp,
  ...props
}: Own & Shared & { slot: string; role?: 'alertdialog'; side?: string; dismiss: DialogDismiss }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  const [described, setDescribed] = useState(0)
  // The content stays on the page through the exit, and leaves with the dialog.
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)

  // The latest props, for handlers and for the effect below, which must run only when `open` changes.
  const latest = useRef({ open, onOpenChange, finalFocus })
  latest.current = { open, onOpenChange, finalFocus }
  const pressedOutside = useRef(false)
  const shown = useRef(false)

  const close = useCallback(() => latest.current.onOpenChange(false), [])
  const register = useCallback(() => {
    setDescribed((count) => count + 1)
    return () => setDescribed((count) => count - 1)
  }, [])
  const parts = useMemo<DialogParts>(() => ({ titleId, descriptionId, register, close }), [titleId, descriptionId, register, close])

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    delete dialog.dataset.closing
    const done = () => {
      // Only after it was really open: a dialog that starts closed must not move the focus.
      if (!shown.current) return
      shown.current = false
      setMounted(false)
      const { finalFocus: to } = latest.current
      const target = typeof to === 'function' ? to() : to
      if (target?.isConnected) target.focus()
    }
    if (open) {
      if (!dialog.open) {
        // The browser's own first-focus rule reads `autofocus`; React doesn't write that attribute.
        dialog.querySelector('[data-autofocus]')?.setAttribute('autofocus', '')
        dialog.showModal()
      }
      shown.current = true
      return
    }
    // Already closed: it never opened, or the browser closed it (a second Escape, for one).
    if (!dialog.open) return done()
    // Play the exit, then close: the same in every browser.
    let live = true
    dialog.dataset.closing = ''
    void settled(dialog).then(() => {
      if (!live) return
      dialog.close()
      delete dialog.dataset.closing
      done()
    })
    return () => {
      live = false
    }
  }, [open])

  /** A press that is on the dimmed page: on the dialog element itself, outside its box. */
  const outside = (event: PointerEvent<HTMLDialogElement>) => {
    if (event.target !== event.currentTarget) return false
    const box = event.currentTarget.getBoundingClientRect()
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom
  }

  return (
    <dialog
      aria-labelledby={props['aria-label'] === undefined ? titleId : undefined}
      aria-describedby={described > 0 ? descriptionId : undefined}
      {...props}
      // Where the browser has `closedby`, `none` also stops its own second-Escape close.
      {...{ closedby: dismiss === 'none' ? 'none' : 'closerequest' }}
      ref={ref}
      role={role}
      data-slot={slot}
      data-side={side}
      onCancel={(event) => {
        // Escape and the phone's Back. Not the "cancel" of a file picker inside, which bubbles here.
        if (event.target !== event.currentTarget) return
        // Closed by us, not by the browser, so the exit plays everywhere.
        event.preventDefault()
        if (dismiss !== 'none') close()
      }}
      onClose={(event) => {
        // The browser closed it itself: tell the app.
        if (event.target === event.currentTarget && latest.current.open) close()
      }}
      onPointerDown={(event) => {
        pressedOutside.current = outside(event)
        onPointerDown?.(event)
      }}
      onPointerUp={(event) => {
        // The press and the release both outside: a text selection dragged onto the dimmed page doesn't count.
        if (dismiss === 'any' && pressedOutside.current && outside(event)) close()
        pressedOutside.current = false
        onPointerUp?.(event)
      }}
    >
      {mounted ? <DialogContext.Provider value={parts}>{children}</DialogContext.Provider> : null}
    </dialog>
  )
}

/**
 * A dialog: a short form or a few settings over the page. Centred; a sheet from the bottom on phones.
 * Always give it a DialogTitle (or an `aria-label`). `data-autofocus` on a field or button inside
 * says where focus starts; otherwise it is the first thing that can take it.
 */
export function Dialog({ dismiss = 'any', ...props }: DialogProps) {
  return <Modal {...props} slot="dialog" dismiss={dismiss} />
}

/**
 * A decision the person must take before going on ("Delete this?"). Announced as an alert, and a
 * press outside does nothing. Put `data-autofocus` on the safe choice. See ConfirmDialog for the usual one.
 */
export function AlertDialog({ dismiss = 'escape', ...props }: AlertDialogProps) {
  return <Modal {...props} slot="alert-dialog" role="alertdialog" dismiss={dismiss} />
}

/** A sheet from an edge of the screen: filters from the bottom, a menu from the side. A dialog in every other way. */
export function Drawer({ dismiss = 'any', side = 'bottom', ...props }: DrawerProps) {
  return <Modal {...props} slot="drawer" side={side} dismiss={dismiss} />
}

function useDialog(part: string): DialogParts {
  const dialog = useContext(DialogContext)
  if (!dialog) throw new Error(`${part} must be inside a Dialog, an AlertDialog or a Drawer`)
  return dialog
}

/** The dialog's name, as a heading. Level 2 by default (a page keeps its one h1); `render` changes the element. */
export function DialogTitle({ render, ...props }: ComponentProps<'h2'> & { render?: RenderProp }) {
  const { titleId } = useDialog('DialogTitle')
  return renderSlot(render, 'h2', { ...props, id: titleId, 'data-slot': 'dialog-title' })
}

/** One or two sentences under the title. Read out with the dialog's name when it opens. */
export function DialogDescription({ render, ...props }: ComponentProps<'p'> & { render?: RenderProp }) {
  const { descriptionId, register } = useDialog('DialogDescription')
  useLayoutEffect(() => register(), [register])
  return renderSlot(render, 'p', { ...props, id: descriptionId, 'data-slot': 'dialog-description' })
}

/** The title and description block at the top. */
export function DialogHeader(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="dialog-header" />
}
/** The scrolling middle. */
export function DialogBody(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="dialog-body" />
}
/** The buttons at the bottom: the main action last. On phones they stack, the main action on top. */
export function DialogFooter(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="dialog-footer" />
}
/** The small bar at the top of a bottom sheet. Decoration only. */
export function DrawerHandle(props: ComponentProps<'span'>) {
  return <span aria-hidden="true" {...props} data-slot="drawer-handle" />
}

export type DialogCloseProps = Omit<ComponentProps<'button'>, 'children'> & {
  /** Draw it as another element. An outline Button by default. */
  render?: RenderProp
  children?: ReactNode
}
/** A button that closes the dialog it is in. Its own `onClick` runs first; `event.preventDefault()` there keeps the dialog open. */
export function DialogClose({ render, onClick, ...props }: DialogCloseProps) {
  const { close } = useDialog('DialogClose')
  return renderSlot(render ?? <Button variant="outline" />, 'button', {
    ...props,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      onClick?.(event)
      if (!event.defaultPrevented) close()
    },
  })
}

/**
 * For a dialog, drawer, menu or popover opened by a button: focus goes back to that button when it
 * closes, in every browser. Spread it on the dialog: `<Dialog {...focusBackTo(anchor)}>`.
 */
export function focusBackTo(anchor: Element | null | undefined): { finalFocus?: () => HTMLElement | null } {
  return typeof HTMLElement !== 'undefined' && anchor instanceof HTMLElement
    ? { finalFocus: () => (anchor.isConnected ? anchor : null) }
    : {}
}

export type ConfirmDialogProps = Shared & {
  title: ReactNode
  description?: ReactNode
  /** The words on the two buttons, in the app's language. Say what happens ("Delete station"), not "OK". */
  confirmLabel: string
  cancelLabel: string
  /** `destructive` makes the confirming button the solid red one: the only place it belongs. */
  tone?: 'default' | 'destructive'
  /**
   * Runs when the person confirms. Return a promise and the dialog stays open, busy and closed to
   * every other way out, until it settles. If it rejects, the dialog stays open and the error is
   * reported (`reportError`): show the person what went wrong from inside `onConfirm`.
   */
  onConfirm: () => void | Promise<void>
}

/**
 * "Are you sure?" as one component: a title, one sentence, Cancel and the confirming button.
 * Focus starts on Cancel; Escape cancels; a press outside does nothing.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'default',
  onConfirm,
  finalFocus,
}: ConfirmDialogProps) {
  const [pending, setPending] = useState(false)
  const confirm = useRef<HTMLButtonElement>(null)
  const failed = useRef(false)
  useEffect(() => {
    // The button was disabled while busy and lost the focus: after a failure, give it back so the person can retry.
    if (pending || !failed.current) return
    failed.current = false
    confirm.current?.focus()
  }, [pending])
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const run = async () => {
    // Not twice: neither while it runs, nor during the exit.
    if (pending || !open) return
    let result: void | Promise<void>
    try {
      result = onConfirm()
      if (result instanceof Promise) {
        setPending(true)
        await result
      }
      onOpenChange(false)
    } catch (error) {
      failed.current = true
      globalThis.reportError?.(error)
    } finally {
      if (alive.current) setPending(false)
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={onOpenChange}
      dismiss={pending ? 'none' : 'escape'}
      {...(finalFocus === undefined ? {} : { finalFocus })}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description ? <DialogDescription>{description}</DialogDescription> : null}
      </DialogHeader>
      <DialogFooter>
        <DialogClose data-autofocus="" aria-disabled={pending || undefined} onClick={(event) => pending && event.preventDefault()}>
          {cancelLabel}
        </DialogClose>
        <Button ref={confirm} variant={tone === 'destructive' ? 'destructive-solid' : 'primary'} busy={pending} onClick={() => void run()}>
          {confirmLabel}
        </Button>
      </DialogFooter>
    </AlertDialog>
  )
}
