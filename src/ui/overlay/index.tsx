/**
 * kit/ui/overlays: dialogs, confirm dialogs, drawers, menus, popovers and tooltips, on UI SDK's
 * behaviours (focus, dismissal, positioning, ARIA) and styled by `@jgb-solutions/kit/ui/overlays.css`
 * from the page's tokens. This is the only module of the design system that carries a behaviour
 * library, so an app keeps it out of its first load: put each overlay in its own file and open it
 * through `lazyOverlay` / `useOverlay` / `LazyOverlay` from `@jgb-solutions/kit/ui`.
 *
 * Apps import overlays from here, never from `@ui-sdk/*` directly: the kit pins the version it is
 * tested with, and the names here stay the same if the library underneath ever changes.
 *
 * A page that uses these needs `@layer ui-sdk;` as the first line of its global stylesheet, and,
 * under a Content-Security-Policy, `style-src-attr 'unsafe-inline'` plus a
 * `<meta property="csp-nonce" nonce="…">` (UI SDK positions popups with inline styles).
 */
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent as AlertDialogSurface,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@ui-sdk/react/alert-dialog'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent as DialogSurface,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@ui-sdk/react/dialog'
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent as DrawerSurface,
  DrawerDescription,
  DrawerHandle,
  DrawerTitle,
  DrawerTrigger,
} from '@ui-sdk/react/drawer'
import { createMenuController, Menu } from '@ui-sdk/react/menu'
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { Button } from '../button'
import type { OverlayProps } from '../lazy'

export {
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@ui-sdk/react/menu'
export {
  Popover,
  PopoverArrow,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '@ui-sdk/react/popover'
export { Tooltip, TooltipArrow, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip'
export { Menu }
export { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger }
export { Dialog, DialogClose, DialogDescription, DialogTitle, DialogTrigger }
export { Drawer, DrawerClose, DrawerDescription, DrawerHandle, DrawerTitle, DrawerTrigger }

/**
 * For a dialog or drawer opened by a button outside it (the lazy pattern): focus goes back to that
 * button when it closes, in every browser. Spread it on the content: `<DialogContent {...focusBackTo(anchor)}>`.
 */
export function focusBackTo(anchor: Element | null | undefined): { finalFocus?: () => HTMLElement | null } {
  return typeof HTMLElement !== 'undefined' && anchor instanceof HTMLElement
    ? { finalFocus: () => (anchor.isConnected ? anchor : null) }
    : {}
}
/**
 * For a menu or popover opened by a button outside it: it opens next to that button and gives focus
 * back to it. Spread it on the content: `<MenuContent {...anchoredTo(anchor)}>`.
 */
export function anchoredTo(anchor: Element | null | undefined): { anchor?: Element; finalFocus?: () => HTMLElement | null } {
  return anchor ? { anchor, ...focusBackTo(anchor) } : {}
}

export type AnchoredMenuProps = OverlayProps & Omit<ComponentProps<typeof Menu>, 'open' | 'defaultOpen' | 'onOpenChange' | 'controller'>

/**
 * A menu opened by a button outside it (the lazy pattern: `useOverlay(menu, { popup: 'menu' })`).
 * It opens next to that button with the first item focused, so the arrow keys work at once, and
 * gives focus back to the button. Inside: a MenuContent (with `{...focusBackTo(anchor)}`) and its items.
 */
export function AnchoredMenu({ open, onOpenChange, anchor, ...props }: AnchoredMenuProps) {
  const [controller] = useState(() => createMenuController())
  useEffect(() => {
    // Opened through the controller, not the `open` prop: only then does the menu move focus to its first item.
    if (open && !controller.isOpen()) void controller.open({ ...(anchor ? { anchor } : {}), focus: 'first' })
    else if (!open && controller.isOpen()) controller.close()
  }, [open, anchor, controller])
  return (
    <Menu
      {...props}
      controller={controller}
      onOpenChange={(next) => {
        if (next !== open) onOpenChange(next)
      }}
    />
  )
}

/** The dialog's surface, with its backdrop. Always give it a DialogTitle (visually hidden if the design has none). */
export function DialogContent(props: ComponentProps<typeof DialogSurface>) {
  return (
    <>
      <DialogBackdrop />
      <DialogSurface {...props} />
    </>
  )
}
/** A confirm dialog's surface, with its backdrop. Put Cancel first: it takes the focus. */
export function AlertDialogContent(props: ComponentProps<typeof AlertDialogSurface>) {
  return (
    <>
      <AlertDialogBackdrop />
      <AlertDialogSurface {...props} />
    </>
  )
}
/** A drawer's surface, with its backdrop. The edge is the Drawer's `side` (bottom by default; `end` for a side menu). */
export function DrawerContent(props: ComponentProps<typeof DrawerSurface>) {
  return (
    <>
      <DrawerBackdrop />
      <DrawerSurface {...props} />
    </>
  )
}

/** The title and description block at the top of a dialog or drawer. */
export function OverlayHeader(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="overlay-header" />
}
/** The scrolling middle of a dialog or drawer. */
export function OverlayBody(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="overlay-body" />
}
/** The buttons at the bottom of a dialog or drawer: the main action last. */
export function OverlayFooter(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="overlay-footer" />
}

export type ConfirmDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  /** The words on the two buttons, in the app's language. Say what happens ("Delete station"), not "OK". */
  confirmLabel: string
  cancelLabel: string
  /** `destructive` makes the confirming button the solid red one: the only place it belongs. */
  tone?: 'default' | 'destructive'
  /**
   * Runs when the person confirms. Return a promise and the dialog stays open, busy and closed to
   * every other way out, until it settles; it stays open if the promise rejects.
   */
  onConfirm: () => void | Promise<void>
  /** Where focus goes when it closes, when the button that opened it is gone (a deleted row): an element or a selector. */
  finalFocus?: ComponentProps<typeof AlertDialogSurface>['finalFocus']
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
  return (
    <AlertDialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <AlertDialogContent {...(finalFocus === undefined ? {} : { finalFocus })}>
        <OverlayHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description ? <AlertDialogDescription>{description}</AlertDialogDescription> : null}
        </OverlayHeader>
        <OverlayFooter>
          <AlertDialogClose render={<Button variant="outline" />}>{cancelLabel}</AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            action={async () => {
              await onConfirm()
            }}
            render={<Button variant={tone === 'destructive' ? 'destructive-solid' : 'primary'} />}
          >
            {confirmLabel}
          </AlertDialogClose>
        </OverlayFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
