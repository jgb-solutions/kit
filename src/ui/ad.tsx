import type { ComponentProps, ReactNode } from 'react'
import { initials } from './display'

export type AdSize = 'banner' | 'leaderboard' | 'rectangle' | 'fluid'

/** A promotion of one of the publisher's own products, shown while no ad fills the slot. */
export type HouseAd = {
  href: string
  /** The product's name. */
  name: string
  /** One line on what it is. */
  tagline: string
  /** A square icon (a full address or a path); left out, the name stands alone. */
  icon?: string | undefined
  /** The words on its button: "Try it", "Open". Left out, there is no button (the whole ad is the link). */
  cta?: string | undefined
}

export type AdSlotProps = Omit<ComponentProps<'aside'>, 'children'> & {
  /**
   * Ads are on for this page. `false` renders nothing at all and reserves no space (a page with ads
   * switched off, a paying member).
   */
  enabled?: boolean
  /**
   * The reserved height: `banner` 100 px, `leaderboard` 90 px, `rectangle` 250 px, `fluid` 280 px.
   * The space is held before anything loads, so an ad never moves the page. `--ad-height` on the slot
   * sets another height.
   */
  size?: AdSize
  /** The small word above the slot: "Advertisement", in the page's language. */
  label: string
  /** Shown while no ad fills the slot. Left out, an unfilled slot keeps its space and stays empty. */
  house?: HouseAd | undefined
  /** The word that marks the house ad as the publisher's own: "From us", "Also by this team". */
  houseLabel?: string | undefined
  /** The ad network's own element (for AdSense, the `<ins class="adsbygoogle">`). */
  children?: ReactNode
}

/**
 * The frame around one ad: a fixed reserved height, a label, the network's element, and a house ad
 * under it. The house ad shows until the network marks its element as filled
 * (`data-ad-status="filled"`, which AdSense sets), so a slot is never a blank box: not while the ad
 * loads, not when none comes, not when the script is blocked. The swap is CSS alone and both are the
 * same height, so nothing shifts.
 *
 * Where slots go is the page's job: never before the first block of real content, never before the
 * third result of a search (`adsAfterContent` in `@jgb-solutions/kit/testing` checks it).
 */
export function AdSlot({ enabled = true, size = 'rectangle', label, house, houseLabel, children, ...props }: AdSlotProps) {
  if (!enabled) return null
  return (
    <aside {...props} data-slot="ad-slot" data-size={size} aria-label={label}>
      <p data-slot="ad-label" aria-hidden="true">
        {label}
      </p>
      <div data-slot="ad-frame">
        {house ? (
          <a data-slot="ad-house" href={house.href}>
            {house.icon ? (
              <img data-slot="ad-house-icon" src={house.icon} alt="" width="48" height="48" loading="lazy" decoding="async" />
            ) : null}
            <span data-slot="ad-house-text">
              {houseLabel ? <span data-slot="ad-house-label">{houseLabel}</span> : null}
              <span data-slot="ad-house-name">{house.name}</span>
              <span data-slot="ad-house-tagline">{house.tagline}</span>
            </span>
            {house.cta ? <span data-slot="ad-house-cta">{house.cta}</span> : null}
            {/* The tall slots' lower corner: the product's icon, or its initials, large. Decoration only. */}
            <span data-slot="ad-house-mark" aria-hidden="true">
              {house.icon ? <img src={house.icon} alt="" width="96" height="96" loading="lazy" decoding="async" /> : initials(house.name)}
            </span>
          </a>
        ) : null}
        {children ? <div data-slot="ad-unit">{children}</div> : null}
      </div>
    </aside>
  )
}

/**
 * One of the house ads for a page, the same one every time for the same `seed` (the page's path),
 * so the server and the browser agree and a page doesn't change its promotion on reload.
 */
export function pickHouseAd(ads: readonly HouseAd[], seed: string): HouseAd | undefined {
  if (ads.length === 0) return undefined
  let hash = 0
  for (const char of seed) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return ads[hash % ads.length]
}
