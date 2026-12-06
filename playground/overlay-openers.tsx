import { useState } from 'react'
import {
  Button,
  Dialog,
  DialogBody,
  DialogClose,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  LazyOverlay,
  lazyOverlay,
  useOverlay,
  type LazyOverlayModule,
  type OverlayProps,
  type UseOverlayOptions,
} from '../src/ui'

/**
 * The buttons that open each overlay, as an app would write them: dialogs and drawers (kit/ui, the
 * browser's own <dialog>) and menus, popovers and tooltips (kit/ui/overlays, on UI SDK). Every button
 * is a plain kit/ui Button that is on the page from the start; the lazy ones' code arrives on idle or
 * on intent. Used by the playground's /overlays page and by the public showcase. Nothing here runs
 * on import, so it renders on the server too.
 */
const demo = <K extends keyof typeof import('./overlays-demos')>(key: K) =>
  lazyOverlay<OverlayProps>(() => import('./overlays-demos').then((module) => ({ default: module[key] })))
const OVERLAYS = {
  confirm: [demo('ConfirmDelete'), 'Delete station', { variant: 'destructive' }, {}],
  settings: [demo('SettingsDialog'), 'Playback settings', { variant: 'outline' }, {}],
  side: [demo('SideMenu'), 'Open menu', { variant: 'outline' }, {}],
  filters: [demo('FiltersSheet'), 'Filters', { variant: 'outline' }, {}],
  menu: [demo('AccountMenu'), 'Account', { variant: 'secondary' }, { popup: 'menu' }],
  info: [demo('InfoPopover'), 'About this list', { variant: 'ghost' }, {}],
  share: [demo('ShareDialog'), 'Share', { variant: 'ghost' }, {}],
} as const satisfies Record<
  string,
  readonly [LazyOverlayModule<OverlayProps>, string, { variant: 'destructive' | 'outline' | 'secondary' | 'ghost' }, UseOverlayOptions]
>

function Opener({ id }: { id: keyof typeof OVERLAYS }) {
  const [overlay, label, look, options] = OVERLAYS[id]
  const state = useOverlay(overlay, options)
  return (
    <>
      <Button {...state.triggerProps} variant={look.variant} busy={state.loading} data-testid={`open-${id}`}>
        {label}
      </Button>
      <LazyOverlay state={state} />
    </>
  )
}

/**
 * A dialog the plain way: it is part of the page's own code (kit/ui, no behaviour library), so it
 * opens at once. A press outside closes it, and focus starts in the field.
 */
function Rename() {
  const [open, setOpen] = useState(false)
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  return (
    <>
      <Button ref={setButton} variant="outline" aria-haspopup="dialog" data-testid="open-rename" onClick={() => setOpen(true)}>
        Rename
      </Button>
      <Dialog open={open} onOpenChange={setOpen} finalFocus={button}>
        <DialogHeader>
          <DialogTitle>Rename the list</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <Field>
            <FieldLabel>Name</FieldLabel>
            <Input name="list" defaultValue="Morning Jazz" data-autofocus="" />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose>Cancel</DialogClose>
          <DialogClose render={<Button />}>Save</DialogClose>
        </DialogFooter>
      </Dialog>
    </>
  )
}

/** Every opener in a row, and the line where the demos say what was chosen. */
export function OverlayButtons() {
  return (
    <>
      <div className="demo-row">
        {(Object.keys(OVERLAYS) as (keyof typeof OVERLAYS)[]).map((id) => (
          <Opener key={id} id={id} />
        ))}
        <Rename />
      </div>
      <p id="log" role="status" style={{ minHeight: '1.5em' }} />
    </>
  )
}
