import { useState } from 'react'
import { Button, Checkbox, Field, FieldGroup, FieldLabel, Input, type OverlayProps } from '../src/ui'
import {
  AnchoredMenu,
  anchoredTo,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHandle,
  DrawerTitle,
  focusBackTo,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  MenuSeparator,
  MenuShortcut,
  OverlayBody,
  OverlayFooter,
  OverlayHeader,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../src/ui/overlays'

/** The playground's overlays. Each is loaded on its own through `lazyOverlay`, as an app would. */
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
    <Dialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogContent {...focusBackTo(anchor)}>
        <OverlayHeader>
          <DialogTitle>Playback</DialogTitle>
          <DialogDescription>These apply on this device.</DialogDescription>
        </OverlayHeader>
        <OverlayBody>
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
        </OverlayBody>
        <OverlayFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Tooltip>
            <TooltipTrigger render={<DialogClose render={<Button />} />}>Save</TooltipTrigger>
            <TooltipContent>Saves and closes</TooltipContent>
          </Tooltip>
        </OverlayFooter>
      </DialogContent>
    </Dialog>
  )
}

export function SideMenu({ open, onOpenChange, anchor }: OverlayProps) {
  return (
    <Drawer side="end" open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DrawerContent {...focusBackTo(anchor)}>
        <OverlayHeader>
          <DrawerTitle>Menu</DrawerTitle>
          <DrawerDescription>Account, language and the rest.</DrawerDescription>
        </OverlayHeader>
        <OverlayBody>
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
        </OverlayBody>
        <OverlayFooter>
          <DrawerClose render={<Button variant="outline" />}>Close</DrawerClose>
        </OverlayFooter>
      </DrawerContent>
    </Drawer>
  )
}

export function FiltersSheet({ open, onOpenChange, anchor }: OverlayProps) {
  return (
    <Drawer side="bottom" open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DrawerContent {...focusBackTo(anchor)}>
        <DrawerHandle />
        <OverlayHeader>
          <DrawerTitle>Filters</DrawerTitle>
        </OverlayHeader>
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
        <OverlayFooter>
          <DrawerClose render={<Button />}>Show results</DrawerClose>
        </OverlayFooter>
      </DrawerContent>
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
