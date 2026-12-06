import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react'
import { renderSlot, type RenderProp } from './render'

type Edges = { start: boolean; end: boolean }
type RailParts = {
  track: RefObject<HTMLUListElement | null>
  edges: Edges
  measure: () => void
  move: (direction: 1 | -1) => void
}
const RailContext = /* @__PURE__ */ createContext<RailParts | null>(null)

function useRail(part: string): RailParts {
  const rail = useContext(RailContext)
  if (!rail) throw new Error(`<${part}> must be inside <Rail>`)
  return rail
}

/** How close to an end counts as "at the end", in px: sub-pixel widths never leave an arrow live. */
const EDGE = 4

export type RailProps = ComponentProps<'section'> & {
  /**
   * `stacked` (default): a header (title, "See all", arrows at the top right) over the row.
   * `inline`: the row and its arrows on one line, for a row of chips with no heading.
   */
  layout?: 'stacked' | 'inline'
}

/**
 * A row that moves sideways: no scrollbar, two arrows at the top right on every screen size (compact
 * on touch screens, with a 44 px touch area), each disabled at its end, both hidden while the whole
 * row fits (their space is kept, so nothing shifts). Swiping and the keyboard still scroll it, and it
 * stays a real list for screen readers.
 *
 *   <Rail>
 *     <RailHeader>
 *       <RailHeading><RailTitle>New this week</RailTitle></RailHeading>
 *       <RailMore render={<a href="/new" />}>See all</RailMore>
 *       <RailArrows previous="Scroll new this week back" next="Scroll new this week on" />
 *     </RailHeader>
 *     <RailTrack>{items.map((item) => <RailItem key={item.id}>…</RailItem>)}</RailTrack>
 *   </Rail>
 */
export function Rail({ layout = 'stacked', children, ...props }: RailProps) {
  const track = useRef<HTMLUListElement | null>(null)
  // Until measured (the server, the first paint) the row counts as fitting: no arrow flashes in.
  const [edges, setEdges] = useState<Edges>({ start: true, end: true })

  const measure = useCallback(() => {
    const el = track.current
    if (!el) return
    // Right-to-left rows scroll into negative numbers.
    const at = Math.abs(el.scrollLeft)
    const next = { start: at <= EDGE, end: at + el.clientWidth >= el.scrollWidth - EDGE }
    setEdges((now) => (now.start === next.start && now.end === next.end ? now : next))
  }, [])

  const move = useCallback((direction: 1 | -1) => {
    const el = track.current
    if (!el) return
    const forward = getComputedStyle(el).direction === 'rtl' ? -1 : 1
    // Most of what is in view, so the last card of one press is the first of the next. The
    // stylesheet makes it smooth, and instant for people who ask for less motion.
    el.scrollBy({ left: forward * direction * el.clientWidth * 0.85 })
  }, [])

  const parts = useMemo(() => ({ track, edges, measure, move }), [edges, measure, move])
  return (
    <RailContext.Provider value={parts}>
      <section {...props} data-slot="rail" data-layout={layout} data-overflow={edges.start && edges.end ? undefined : ''}>
        {children}
      </section>
    </RailContext.Provider>
  )
}

/** The line above the row: the heading on the left; "See all" and the arrows at the top right. */
export function RailHeader(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="rail-header" />
}
/** The title and its one-line hint. */
export function RailHeading(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="rail-heading" />
}
/** An `<h2>` by default; `render={<h3 />}` changes the level. */
export function RailTitle({ render, ...props }: ComponentProps<'h2'> & { render?: RenderProp }) {
  return renderSlot(render, 'h2', { ...props, 'data-slot': 'rail-title' })
}
export function RailDescription(props: ComponentProps<'p'>) {
  return <p {...props} data-slot="rail-description" />
}
/** The "See all" link: `render={<a href="/all" />}`. Its touch area is 44 px tall. */
export function RailMore({ render, children, ...props }: ComponentProps<'a'> & { render?: RenderProp }) {
  return renderSlot(render, 'a', {
    ...props,
    'data-slot': 'rail-more',
    children: (
      <>
        {children}
        <Chevron />
      </>
    ),
  })
}

export type RailArrowsProps = Omit<ComponentProps<'div'>, 'children'> & {
  /** The back arrow's name, with the row's name in it: "Scroll genres back". */
  previous: string
  /** The forward arrow's name: "Scroll genres on". */
  next: string
}
/** The row's two arrows. Hidden (space kept) while the whole row fits. */
export function RailArrows({ previous, next, ...props }: RailArrowsProps) {
  const { edges, move } = useRail('RailArrows')
  return (
    <div {...props} data-slot="rail-arrows" data-idle={edges.start && edges.end ? '' : undefined}>
      <button
        type="button"
        data-slot="rail-arrow"
        data-side="previous"
        aria-label={previous}
        disabled={edges.start}
        onClick={() => move(-1)}
      >
        <Chevron />
      </button>
      <button type="button" data-slot="rail-arrow" data-side="next" aria-label={next} disabled={edges.end} onClick={() => move(1)}>
        <Chevron />
      </button>
    </div>
  )
}

/** The list that scrolls. Give it an `aria-label` when the row has no title. */
export function RailTrack({ children, onScroll, ...props }: ComponentProps<'ul'>) {
  const { track, edges, measure } = useRail('RailTrack')

  // The row's own width changes (a resize, a font arriving).
  useEffect(() => {
    const el = track.current
    if (!el) return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [track, measure])
  // Its content changes (more items arrive) without its width changing.
  useEffect(measure)

  return (
    <ul
      {...props}
      ref={track}
      data-slot="rail-track"
      // Fades the far edge while more is hidden there.
      data-more={edges.end ? undefined : ''}
      onScroll={(event) => {
        measure()
        onScroll?.(event)
      }}
    >
      {children}
    </ul>
  )
}

/** One item of the row. Its width comes from its content, or from `--rail-item-width` on the rail. */
export function RailItem(props: ComponentProps<'li'>) {
  return <li {...props} data-slot="rail-item" />
}

/** Points forward; the stylesheet turns it for "previous" and for right-to-left pages. */
function Chevron(): ReactNode {
  return (
    <svg
      data-icon=""
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  )
}
