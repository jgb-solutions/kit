import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  AlertDialog,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Drawer,
  focusBackTo,
} from './dialog'

const nothing = () => undefined

describe('Dialog', () => {
  test('closed: the element is there, empty, and never open in the markup', () => {
    const html = renderToStaticMarkup(
      <Dialog open={false} onOpenChange={nothing}>
        <DialogTitle>Rename</DialogTitle>
      </Dialog>,
    )
    expect(html).toStartWith('<dialog')
    expect(html).toContain('data-slot="dialog"')
    expect(html).not.toContain('Rename')
    // `open` is the browser's to set (showModal): written by hand it would open without the page going inert.
    expect(html).not.toMatch(/<dialog[^>]*\sopen/)
  })

  test('open: its title names it, and no ARIA role is added to what the browser already knows', () => {
    const html = renderToStaticMarkup(
      <Dialog open onOpenChange={nothing}>
        <DialogHeader>
          <DialogTitle>Rename the list</DialogTitle>
          <DialogDescription>Shown on every device.</DialogDescription>
        </DialogHeader>
      </Dialog>,
    )
    const id = /<h2 id="([^"]+)" data-slot="dialog-title">Rename the list<\/h2>/.exec(html)?.[1]
    expect(id).toBeDefined()
    expect(html).toContain(`aria-labelledby="${id}"`)
    expect(html).toContain('data-slot="dialog-description"')
    expect(html).not.toContain('role=')
    expect(html).not.toContain('aria-modal')
    expect(html).not.toMatch(/<dialog[^>]*\sopen/)
  })

  test('an aria-label replaces the title as its name', () => {
    const html = renderToStaticMarkup(<Dialog open onOpenChange={nothing} aria-label="Search" />)
    expect(html).toContain('aria-label="Search"')
    expect(html).not.toContain('aria-labelledby')
  })

  test('how it can be left reaches the browser: only "none" switches its own close requests off', () => {
    const closedby = (dismiss: 'any' | 'escape' | 'none') =>
      /closedby="(\w+)"/.exec(renderToStaticMarkup(<Dialog open={false} onOpenChange={nothing} dismiss={dismiss} />))?.[1]
    expect(closedby('any')).toBe('closerequest')
    expect(closedby('escape')).toBe('closerequest')
    expect(closedby('none')).toBe('none')
  })

  test('AlertDialog is announced as an alert; Drawer says its edge, bottom by default', () => {
    expect(renderToStaticMarkup(<AlertDialog open={false} onOpenChange={nothing} />)).toContain('role="alertdialog"')
    expect(renderToStaticMarkup(<AlertDialog open={false} onOpenChange={nothing} />)).toContain('data-slot="alert-dialog"')
    expect(renderToStaticMarkup(<Drawer open={false} onOpenChange={nothing} />)).toContain('data-side="bottom"')
    const side = renderToStaticMarkup(<Drawer open={false} onOpenChange={nothing} side="end" />)
    expect(side).toContain('data-slot="drawer"')
    expect(side).toContain('data-side="end"')
  })

  test('DialogClose is an outline button by default, and takes another look through render', () => {
    const html = renderToStaticMarkup(
      <Dialog open onOpenChange={nothing}>
        <DialogFooter>
          <DialogClose>Cancel</DialogClose>
        </DialogFooter>
      </Dialog>,
    )
    expect(html).toContain('data-slot="dialog-footer"')
    expect(html).toMatch(/<button[^>]*type="button"[^>]*data-slot="button"[^>]*data-variant="outline"/)
  })

  test('a part outside a dialog says so', () => {
    expect(() => renderToStaticMarkup(<DialogClose>Cancel</DialogClose>)).toThrow('DialogClose must be inside a Dialog')
    expect(() => renderToStaticMarkup(<DialogTitle>Title</DialogTitle>)).toThrow('DialogTitle must be inside a Dialog')
  })
})

describe('ConfirmDialog', () => {
  const html = renderToStaticMarkup(
    <ConfirmDialog
      open
      onOpenChange={nothing}
      title="Delete the list?"
      description="This can’t be undone."
      cancelLabel="Keep it"
      confirmLabel="Delete list"
      tone="destructive"
      onConfirm={nothing}
    />,
  )

  test('an alert dialog whose focus starts on the safe choice', () => {
    expect(html).toContain('role="alertdialog"')
    expect(html).toMatch(/<button[^>]*data-autofocus=""[^>]*>.*Keep it/)
    expect(html.indexOf('Keep it')).toBeLessThan(html.indexOf('Delete list'))
  })

  test('the confirming button is the solid red one only when destructive', () => {
    expect(html).toMatch(/data-variant="destructive-solid"[^>]*>.*Delete list/)
    const plain = renderToStaticMarkup(
      <ConfirmDialog open onOpenChange={nothing} title="Publish?" cancelLabel="Not yet" confirmLabel="Publish" onConfirm={nothing} />,
    )
    expect(plain).toContain('data-variant="primary"')
    expect(plain).not.toContain('destructive-solid')
  })
})

describe('focusBackTo', () => {
  test('nothing to give when there is no button (or no DOM, on the server)', () => {
    expect(focusBackTo(null)).toEqual({})
    expect(focusBackTo(undefined)).toEqual({})
  })
})
