import { Component, lazy, Suspense, useEffect, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react'

/**
 * Overlays (dialogs, sheets, menus, popovers) carry a behaviour library, so they stay out of an
 * app's first load: the app's overlay lives in its own file, loaded when the browser is idle or
 * when the person shows intent (hover, focus or touch on the button that opens it).
 *
 *   const searchDialog = lazyOverlay(() => import('./SearchDialog'))   // default export: (props: OverlayProps) => …
 *
 *   function SearchButton() {
 *     const search = useOverlay(searchDialog)
 *     return (
 *       <>
 *         <Button {...search.triggerProps} busy={search.loading}>Search</Button>
 *         <LazyOverlay state={search} />
 *       </>
 *     )
 *   }
 *
 * Nothing of the overlay renders, on the server or in the browser, until it is first opened.
 */
export type OverlayProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /**
   * The button that opened it. A menu or popover passes it to its content's `anchor` (so it opens
   * next to the button) and `finalFocus` (so focus goes back there); a dialog to `finalFocus`.
   */
  anchor?: Element | null
}

export type LazyOverlayModule<P extends OverlayProps> = {
  /** The overlay, as a lazy component. Read it at render time: after a failed load it is a fresh one, so the next try loads again. */
  readonly Component: LazyExoticComponent<ComponentType<P>>
  /** Starts the download, once. Safe to call on every hover. */
  preload: () => Promise<void>
  /** The code has arrived. */
  readonly loaded: boolean
}

/** Wraps `() => import('./MyDialog')` (a module whose default export is the overlay). */
export function lazyOverlay<P extends OverlayProps>(load: () => Promise<{ default: ComponentType<P> }>): LazyOverlayModule<P> {
  let pending: Promise<{ default: ComponentType<P> }> | undefined
  let loaded = false
  let component = lazy(once)
  function once() {
    pending ??= load().then(
      (module) => {
        loaded = true
        return module
      },
      (error: unknown) => {
        // A failed download (offline, a deploy in between) must not stick: the next try starts over.
        pending = undefined
        component = lazy(once)
        throw error
      },
    )
    return pending
  }
  return {
    get Component() {
      return component
    },
    get loaded() {
      return loaded
    },
    preload: () =>
      once().then(
        () => undefined,
        () => undefined,
      ),
  }
}

type Idle = { requestIdleCallback?: (run: () => void, options?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void }
type Connection = { connection?: { saveData?: boolean } }

/** Runs `run` when the browser has nothing better to do. Not at all for someone saving data: intent still loads it. */
function whenIdle(run: () => void): () => void {
  if ((navigator as Navigator & Connection).connection?.saveData) return () => undefined
  const idle = window as Window & Idle
  if (idle.requestIdleCallback) {
    const id = idle.requestIdleCallback(run, { timeout: 4000 })
    return () => idle.cancelIdleCallback?.(id)
  }
  const id = setTimeout(run, 2000)
  return () => clearTimeout(id)
}

export type OverlayState<P extends OverlayProps> = {
  open: boolean
  setOpen: (open: boolean) => void
  /** The button was pressed and the code is still on its way: pass it to the button's `busy`. */
  loading: boolean
  /** The button that opens it, once it is on the page. */
  anchor: Element | null
  /** Spread on the button that opens the overlay. */
  triggerProps: {
    ref: (element: Element | null) => void
    onPointerEnter: () => void
    onFocus: () => void
    onTouchStart: () => void
    onClick: () => void
    onKeyDown: (event: { key: string; preventDefault: () => void }) => void
    'aria-expanded': boolean
    'aria-haspopup': 'dialog' | 'menu' | 'listbox' | 'true'
  }
  /** For LazyOverlay. */
  overlay: LazyOverlayModule<P>
  mounted: boolean
}

export type UseOverlayOptions = {
  /** When to fetch the code before it's asked for: when the browser is idle (the default), or only on hover, focus or touch. */
  preload?: 'idle' | 'intent'
  /** What opens, for screen readers: `dialog` by default. */
  popup?: 'dialog' | 'menu' | 'listbox' | 'true'
}

/** The open state of one lazy overlay, and the props for the button that opens it. */
export function useOverlay<P extends OverlayProps>(overlay: LazyOverlayModule<P>, options: UseOverlayOptions = {}): OverlayState<P> {
  const { preload = 'idle', popup = 'dialog' } = options
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [anchor, setAnchor] = useState<Element | null>(null)
  const show = () => {
    setMounted(true)
    setOpen(true)
    if (overlay.loaded) return
    setLoading(true)
    void overlay.preload().then(() => setLoading(false))
  }
  useEffect(() => (preload === 'idle' ? whenIdle(() => void overlay.preload()) : undefined), [overlay, preload])
  const warm = () => void overlay.preload()
  return {
    open,
    setOpen,
    loading,
    overlay,
    mounted,
    anchor,
    triggerProps: {
      ref: setAnchor,
      onPointerEnter: warm,
      onFocus: warm,
      onTouchStart: warm,
      onClick: show,
      // A menu button also opens with the arrow keys, as menu buttons do.
      onKeyDown: (event) => {
        if (popup !== 'menu' || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
        event.preventDefault()
        show()
      },
      'aria-expanded': open,
      'aria-haspopup': popup,
    },
  }
}

class Boundary extends Component<{ onError: (error: unknown) => void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override componentDidCatch(error: unknown) {
    this.props.onError(error)
  }
  override render() {
    return this.state.failed ? null : this.props.children
  }
}

export type LazyOverlayProps<P extends OverlayProps> = {
  state: OverlayState<P>
  /** The download failed (offline, or a new deploy replaced the file). The overlay has closed; say so in the app's own way. */
  onError?: (error: unknown) => void
} & Omit<P, keyof OverlayProps>

/** Renders a lazy overlay once it has been opened, and nothing before. Extra props go to the overlay. */
export function LazyOverlay<P extends OverlayProps>({ state, onError, ...props }: LazyOverlayProps<P>) {
  const [attempt, setAttempt] = useState(0)
  if (!state.mounted) return null
  // The overlay's own props were checked by this component's props; here they are just passed on.
  const Overlay = state.overlay.Component as unknown as ComponentType<Record<string, unknown>>
  return (
    <Boundary
      key={attempt}
      onError={(error) => {
        state.setOpen(false)
        setAttempt((count) => count + 1)
        onError?.(error)
      }}
    >
      <Suspense fallback={null}>
        {state.open || state.overlay.loaded ? (
          <Overlay {...props} anchor={state.anchor} open={state.open} onOpenChange={state.setOpen} />
        ) : null}
      </Suspense>
    </Boundary>
  )
}
