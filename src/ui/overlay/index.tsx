/**
 * kit/ui/overlays: menus, popovers and tooltips, on UI SDK's behaviours (focus, dismissal,
 * positioning next to a button, ARIA) and styled by `@jgb-solutions/kit/ui/overlays.css` from the
 * page's tokens. This is the only module of the design system that carries a behaviour library, so
 * an app keeps it out of its first load: put each overlay in its own file and open it through
 * `lazyOverlay` / `useOverlay` / `LazyOverlay` from `@jgb-solutions/kit/ui`.
 *
 * Dialogs, confirm dialogs and drawers are not here: they are the browser's own `<dialog>`, in
 * `@jgb-solutions/kit/ui` (Dialog, AlertDialog, ConfirmDialog, Drawer), and need none of this.
 *
 * Apps import overlays from here, never from `@ui-sdk/*` directly: the kit pins the version it is
 * tested with, and the names here stay the same if the library underneath ever changes.
 *
 * A page that uses these needs `@layer ui-sdk;` as the first line of its global stylesheet, and,
 * under a Content-Security-Policy, `style-src-attr 'unsafe-inline'` plus a
 * `<meta property="csp-nonce" nonce="…">` (UI SDK positions popups with inline styles).
 */
import { createMenuController, Menu } from '@ui-sdk/react/menu'
import { useEffect, useState, type ComponentProps } from 'react'
import { focusBackTo } from '../dialog'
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
export { focusBackTo, Menu }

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
