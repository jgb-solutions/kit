import { useState } from 'react'
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogBody,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Drawer,
  DrawerHandle,
  Field,
  FieldGroup,
  FieldLabel,
  focusBackTo,
  Input,
  type OverlayProps,
} from '../src/ui'
import {
  AnchoredMenu,
  anchoredTo,
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../src/ui/overlays'

/**
 * The playground's overlays, loaded through `lazyOverlay` as an app would load a menu or a popover.
 * The dialogs and drawers here are the browser's own `<dialog>` (kit/ui) and would not need it: the
 * Rename dialog on the page itself shows one opened with no loading step.
 */
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const say = (text: string) => {
  document.getElementById('log')!.textContent = text
}

export function ConfirmDelete({ open, onOpenChange, anchor }: OverlayProps) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Delete “Morning Jazz”?"
      description="The station leaves every list at once. This can’t be undone."
      cancelLabel="Keep it"
      confirmLabel="Delete station"
      tone="destructive"
      {...focusBackTo(anchor)}
      onConfirm={async () => {
        await wait(400)
        say('deleted')
      }}
    />
  )
}

export function SettingsDialog({ open, onOpenChange, anchor }: OverlayProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} {...focusBackTo(anchor)}>
      <DialogHeader>
        <DialogTitle>Playback</DialogTitle>
        <DialogDescription>These apply on this device.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <FieldGroup>
          <Field>
            <FieldLabel>Display name</FieldLabel>
            <Input name="name" defaultValue="Ada Lovelace" />
          </Field>
          <Field orientation="horizontal">
            <Checkbox name="autoplay" defaultChecked />
            <FieldLabel>Autoplay the next one</FieldLabel>
          </Field>
        </FieldGroup>
      </DialogBody>
      <DialogFooter>
        <DialogClose>Cancel</DialogClose>
        <Tooltip>
          <TooltipTrigger render={<DialogClose render={<Button />} />}>Save</TooltipTrigger>
          <TooltipContent>Saves and closes</TooltipContent>
        </Tooltip>
      </DialogFooter>
    </Dialog>
  )
}

export function SideMenu({ open, onOpenChange, anchor }: OverlayProps) {
  return (
    <Drawer side="end" open={open} onOpenChange={onOpenChange} {...focusBackTo(anchor)}>
      <DialogHeader>
        <DialogTitle>Menu</DialogTitle>
        <DialogDescription>Account, language and the rest.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <FieldGroup>
          <Button variant="ghost" style={{ justifyContent: 'flex-start' }} render={<a href="#account" />}>
            Your account
          </Button>
          <Button variant="ghost" style={{ justifyContent: 'flex-start' }} render={<a href="#language" />}>
            Language
          </Button>
          <Button variant="ghost" style={{ justifyContent: 'flex-start' }} render={<a href="#about" />}>
            About
          </Button>
        </FieldGroup>
      </DialogBody>
      <DialogFooter>
        <DialogClose>Close</DialogClose>
      </DialogFooter>
    </Drawer>
  )
}

export function FiltersSheet({ open, onOpenChange, anchor }: OverlayProps) {
  return (
    <Drawer side="bottom" open={open} onOpenChange={onOpenChange} {...focusBackTo(anchor)}>
      <DrawerHandle />
      <DialogHeader>
        <DialogTitle>Filters</DialogTitle>
      </DialogHeader>
      <FieldGroup>
        <Field orientation="horizontal">
          <Checkbox name="live" defaultChecked />
          <FieldLabel>Live now</FieldLabel>
        </Field>
        <Field orientation="horizontal">
          <Checkbox name="hd" />
          <FieldLabel>High quality only</FieldLabel>
        </Field>
      </FieldGroup>
      <DialogFooter>
        <DialogClose render={<Button />}>Show results</DialogClose>
      </DialogFooter>
    </Drawer>
  )
}

export function AccountMenu({ open, onOpenChange, anchor }: OverlayProps) {
  const [compact, setCompact] = useState(true)
  return (
    <AnchoredMenu open={open} onOpenChange={onOpenChange} anchor={anchor ?? null} onAction={(value) => say(`chose ${String(value)}`)}>
      <MenuContent {...focusBackTo(anchor)} align="end" sideOffset={6}>
        <MenuGroup>
          <MenuGroupLabel>Ada Lovelace</MenuGroupLabel>
          <MenuItem value="account">
            Your account <MenuShortcut>G A</MenuShortcut>
          </MenuItem>
          <MenuItem value="docs" render={<a href="#docs" />}>
            Help
          </MenuItem>
        </MenuGroup>
        <MenuSeparator />
        <MenuCheckboxItem value="compact" checked={compact} onCheckedChange={(next) => setCompact(Boolean(next))}>
          <MenuItemIndicator>✓</MenuItemIndicator>
          Compact rows
        </MenuCheckboxItem>
        <MenuSeparator />
        <MenuItem value="sign-out" destructive>
          Sign out
        </MenuItem>
      </MenuContent>
    </AnchoredMenu>
  )
}

export function InfoPopover({ open, onOpenChange, anchor }: OverlayProps) {
  return (
    <Popover open={open} onOpenChange={(next) => onOpenChange(next)}>
      <PopoverContent {...anchoredTo(anchor)} sideOffset={6}>
        <PopoverTitle>Where this comes from</PopoverTitle>
        <PopoverDescription>Stations are checked every hour. A grey dot means the last check failed.</PopoverDescription>
        <PopoverClose render={<Button size="sm" variant="outline" />}>Got it</PopoverClose>
      </PopoverContent>
    </Popover>
  )
}

/** A menu inside a dialog: Escape closes the menu first, then the dialog. */
export function ShareDialog({ open, onOpenChange, anchor }: OverlayProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} {...focusBackTo(anchor)}>
      <DialogHeader>
        <DialogTitle>Share this list</DialogTitle>
        <DialogDescription>Anyone with the link can listen.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Menu onAction={(value) => say(`chose ${String(value)}`)}>
          <MenuTrigger render={<Button variant="outline" />}>Who can open it</MenuTrigger>
          <MenuContent sideOffset={6}>
            <MenuItem value="anyone">Anyone with the link</MenuItem>
            <MenuItem value="people">Only people I add</MenuItem>
          </MenuContent>
        </Menu>
      </DialogBody>
      <DialogFooter>
        <DialogClose>Done</DialogClose>
      </DialogFooter>
    </Dialog>
  )
}
