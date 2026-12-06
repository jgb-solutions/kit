import { createRoot } from 'react-dom/client'
import { scaleCss, themeCss } from '../src/tokens'
import { useState } from 'react'
import {
  Button,
  Chip,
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
import { LOOK_NAMES, lookOf, LOOKS } from './ui-themes'

/**
 * Dialogs and drawers (kit/ui, the browser's own <dialog>) and menus, popovers and tooltips
 * (kit/ui/overlays, on UI SDK). Every button below is a plain kit/ui Button that was on the page
 * from the start; the lazy ones' code arrives on idle or on intent.
 * `?theme=`, `?scheme=light|dark`.
 */
const params = new URLSearchParams(location.search)
const name = lookOf(params.get('theme'))
const look = LOOKS[name]
const scheme = params.get('scheme') === 'dark' ? 'dark' : params.get('scheme') === 'light' ? 'light' : null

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

function Page() {
  return (
    <main className="demo-page">
      <header className="demo-top">
        <div>
          <h1>Overlays</h1>
          <p>
            Each button is plain HTML from the first paint. Its overlay loads when the browser is idle, or when you reach for the button.
          </p>
        </div>
        <nav className="demo-nav" aria-label="Themes">
          {LOOK_NAMES.map((key) => (
            <Chip key={key} selected={key === name} render={<a href={`/overlays?theme=${key}`} />}>
              {LOOKS[key].label}
            </Chip>
          ))}
        </nav>
      </header>
      <div className="demo-row">
        {(Object.keys(OVERLAYS) as (keyof typeof OVERLAYS)[]).map((id) => (
          <Opener key={id} id={id} />
        ))}
        <Rename />
      </div>
      <p id="log" role="status" style={{ minHeight: '1.5em' }} />
    </main>
  )
}

const style = document.createElement('style')
style.textContent = [scaleCss(), themeCss(look.theme), look.skin ?? ''].join('\n')
document.head.append(style)
if (scheme) document.documentElement.dataset.theme = scheme
if (name === 'admin') document.documentElement.dataset.density = 'compact'
createRoot(document.getElementById('root')!).render(<Page />)
