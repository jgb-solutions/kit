import type { ComponentProps, ReactNode } from 'react'
import { renderSlot, type RenderProp } from './render'

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'destructive'

export type BadgeProps = ComponentProps<'span'> & {
  /** `default` is the brand; the status tones always come with a word, never colour alone. */
  variant?: 'default' | 'secondary' | 'outline' | 'success' | 'warning' | 'info' | 'destructive'
}
/** A short status or count. */
export function Badge({ variant = 'default', ...props }: BadgeProps) {
  return <span {...props} data-slot="badge" data-variant={variant} />
}

export type ChipProps = Omit<ComponentProps<'button'>, 'children'> & {
  /** The chosen one: `aria-pressed` on a button, `aria-current` on a link. */
  selected?: boolean
  /** Draw it as a link: `render={<a href="/genre/jazz" />}`. */
  render?: RenderProp
  children?: ReactNode
}
/** A filter or category pill: a toggle button, or a link with `render`. */
export function Chip({ selected = false, render, children, ...props }: ChipProps) {
  return renderSlot(render, 'button', {
    ...(render ? { 'aria-current': selected ? 'true' : undefined } : { type: 'button', 'aria-pressed': selected }),
    ...props,
    'data-slot': 'chip',
    'data-selected': selected ? '' : undefined,
    children,
  })
}
/** The number beside a chip's label. */
export function ChipCount(props: ComponentProps<'span'>) {
  return <span {...props} data-slot="chip-count" />
}

export type CardProps = ComponentProps<'div'> & {
  /** The whole card is one link or button (give it a `CardLink` inside): it lifts on hover and shows the focus ring. */
  interactive?: boolean
  render?: RenderProp
}
/** A surface for one topic. Compose it: CardHeader (CardTitle, CardDescription, CardAction), CardContent, CardFooter. */
export function Card({ interactive = false, render, ...props }: CardProps) {
  return renderSlot(render, 'div', { ...props, 'data-slot': 'card', 'data-interactive': interactive ? '' : undefined })
}
export function CardHeader(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="card-header" />
}
/** An `<h3>` by default; `render={<h2 />}` changes the level. */
export function CardTitle({ render, ...props }: ComponentProps<'h3'> & { render?: RenderProp }) {
  return renderSlot(render, 'h3', { ...props, 'data-slot': 'card-title' })
}
export function CardDescription(props: ComponentProps<'p'>) {
  return <p {...props} data-slot="card-description" />
}
/** A button or menu at the top right of the header. */
export function CardAction(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="card-action" />
}
export function CardContent(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="card-content" />
}
export function CardFooter(props: ComponentProps<'div'>) {
  return <div {...props} data-slot="card-footer" />
}
/** The one link of an interactive card: its hit area covers the card. */
export function CardLink({ render, ...props }: ComponentProps<'a'> & { render?: RenderProp }) {
  return renderSlot(render, 'a', { ...props, 'data-slot': 'card-link' })
}

/** The first letters of the first two words, for an avatar with no picture. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = (words.length > 1 ? [words[0]!, words[words.length - 1]!] : words).map((word) => Array.from(word)[0] ?? '')
  return letters.join('').toLocaleUpperCase()
}
/** A steady tone (1 to 5) from a name, so the same person always gets the same colour. */
export function avatarTone(name: string): number {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return (hash % 5) + 1
}

export type AvatarProps = Omit<ComponentProps<'span'>, 'children'> & {
  /** The person's or thing's name: the initials and the colour come from it. */
  name: string
  src?: string | null | undefined
  size?: 'sm' | 'md' | 'lg'
  /** The name is written right next to it, so screen readers skip the avatar. */
  decorative?: boolean
}
/**
 * A picture with a fallback: the initials sit under the image, on a colour made from the name, so a
 * missing or slow picture is never a blank circle.
 */
export function Avatar({ name, src, size = 'md', decorative = false, ...props }: AvatarProps) {
  return (
    <span
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })}
      {...props}
      data-slot="avatar"
      data-size={size}
      data-tone={avatarTone(name)}
    >
      <span data-slot="avatar-fallback" aria-hidden="true">
        {initials(name)}
      </span>
      {src ? <img data-slot="avatar-image" src={src} alt="" loading="lazy" decoding="async" /> : null}
    </span>
  )
}

export type PosterProps = Omit<ComponentProps<'span'>, 'children'> & {
  /** The title of the film, album, station or channel: the initials and the colour come from it. */
  name: string
  src?: string | null | undefined
  /** The picture's shape: a square cover, an upright poster, a wide still. */
  ratio?: 'square' | 'portrait' | 'wide'
  /** The title is written right next to it, so screen readers skip the picture. */
  decorative?: boolean
  /** Pictures above the fold load at once (`eager`); the rest when they come near the screen. */
  loading?: 'lazy' | 'eager'
}
/**
 * A cover, poster or logo with a fallback: the box keeps its shape before the picture arrives (so
 * nothing shifts), and shows the title's initials on a colour made from the title when there is no
 * picture or it fails to load. Its width comes from where it sits.
 */
export function Poster({ name, src, ratio = 'square', decorative = false, loading = 'lazy', ...props }: PosterProps) {
  return (
    <span
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })}
      {...props}
      data-slot="poster"
      data-ratio={ratio}
      data-tone={avatarTone(name)}
    >
      <span data-slot="poster-fallback" aria-hidden="true">
        {initials(name)}
      </span>
      {src ? <img data-slot="poster-image" src={src} alt="" loading={loading} decoding="async" /> : null}
    </span>
  )
}

export type SeparatorProps = ComponentProps<'div'> & { orientation?: 'horizontal' | 'vertical'; decorative?: boolean }
/** A divider. Decorative by default; with `decorative={false}` it is announced as a separator. */
export function Separator({ orientation = 'horizontal', decorative = true, ...props }: SeparatorProps) {
  return (
    <div
      {...(decorative ? { role: 'none' } : { role: 'separator', 'aria-orientation': orientation })}
      {...props}
      data-slot="separator"
      data-orientation={orientation}
    />
  )
}

/** A key, as in "press ⌘K". */
export function Kbd(props: ComponentProps<'kbd'>) {
  return <kbd {...props} data-slot="kbd" />
}

/** Text for screen readers only. */
export function VisuallyHidden(props: ComponentProps<'span'>) {
  return <span {...props} data-slot="visually-hidden" />
}
