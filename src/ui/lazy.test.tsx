import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { LazyOverlay, lazyOverlay, type OverlayProps, type OverlayState } from './lazy'

const Dialog = ({ open, title }: OverlayProps & { title: string }) => (open ? <p>{title}</p> : null)

describe('lazyOverlay', () => {
  test('loads once, however often it is warmed', async () => {
    let loads = 0
    const overlay = lazyOverlay(async () => (loads++, { default: Dialog }))
    expect(overlay.loaded).toBe(false)
    await Promise.all([overlay.preload(), overlay.preload(), overlay.preload()])
    expect(loads).toBe(1)
    expect(overlay.loaded).toBe(true)
  })

  test('a failed download does not stick: the next try loads again, with a fresh component', async () => {
    let loads = 0
    const overlay = lazyOverlay(async () => {
      if (++loads === 1) throw new Error('offline')
      return { default: Dialog }
    })
    const first = overlay.Component
    await overlay.preload() // never rejects: warming is best effort
    expect(overlay.loaded).toBe(false)
    expect(overlay.Component).not.toBe(first)
    await overlay.preload()
    expect(loads).toBe(2)
    expect(overlay.loaded).toBe(true)
  })
})

describe('LazyOverlay', () => {
  const state = (over: Partial<OverlayState<OverlayProps & { title: string }>>): OverlayState<OverlayProps & { title: string }> => ({
    open: false,
    setOpen: () => undefined,
    loading: false,
    mounted: false,
    anchor: null,
    overlay: lazyOverlay(async () => ({ default: Dialog })),
    triggerProps: {
      ref: () => undefined,
      onKeyDown: () => undefined,
      onPointerEnter: () => undefined,
      onFocus: () => undefined,
      onTouchStart: () => undefined,
      onClick: () => undefined,
      'aria-expanded': false,
      'aria-haspopup': 'dialog',
    },
    ...over,
  })

  test('renders nothing on the server, and nothing before the first open', () => {
    expect(renderToStaticMarkup(<LazyOverlay state={state({})} title="Search" />)).toBe('')
  })
})
