/**
 * kit/images: image addresses through wsrv.nl (https://wsrv.nl/docs/), the same in every app. No
 * framework, no dependency, runs anywhere (server, browser, Worker).
 *
 * The owner's rule: every image goes through wsrv.nl at its display size, with a srcset of 1x and 2x,
 * as WebP, lazy except the page's LCP image. An app never builds these addresses by hand: the server
 * (the oRPC procedure) calls `sizedImage` and returns the sized URLs, so a change of service needs no
 * app release.
 *
 *   const { src, srcset } = sizedImage(photo, { width: 160, height: 240 }) ?? { src: placeholder }
 */

/** wsrv.nl's address; the only host this module writes. */
export const WSRV_ORIGIN = 'https://wsrv.nl'

/** wsrv.nl's `fit` values (https://wsrv.nl/docs/fit). */
export type ImageFit = 'inside' | 'outside' | 'cover' | 'fill' | 'contain'
/** Output formats worth serving; webp is the default. */
export type ImageFormat = 'webp' | 'avif' | 'jpg' | 'png'

export type ImageOptions = {
  /** Width in CSS pixels the image is shown at (at 1x). A number from 1 to 4096. */
  width?: number
  /** Height in CSS pixels (at 1x), for a cropped box. A number from 1 to 4096. */
  height?: number
  /** How the image fills width x height. With a height the default is `cover`; without one, wsrv's own. */
  fit?: ImageFit
  /** Default `webp`. */
  format?: ImageFormat
  /** 1 to 100. Default 75. */
  quality?: number
  /** Device pixel ratio: scales width and height, so `dpr: 2` at width 160 gives a 320 px file. Default 1. */
  dpr?: 1 | 2 | 3
  /** Where a crop keeps its focus; `top` keeps faces in a cropped photo (wsrv's `a`). */
  align?: 'top' | 'center' | 'bottom' | 'left' | 'right'
  /**
   * Where to send the browser when wsrv.nl can't fetch the source: `source` (default) redirects to the
   * original file (wsrv's `default=1`); an http(s) address redirects to that picture; `none` shows wsrv's error.
   */
  fallback?: 'source' | 'none' | (string & {})
}

export type SizedImage = {
  /** The largest file: the `src` attribute, for browsers without srcset. */
  src: string
  /** `<url> 1x, <url> 2x`; undefined when the address was already wsrv.nl's and is used as it came. */
  srcset: string | undefined
}

const MAX_URL_LENGTH = 2048
const MAX_SIZE = 4096

/** Only plain http and https sources: no data:, javascript:, file:, relative or protocol-relative addresses, no credentials. */
export function isProxyableSource(src: string): boolean {
  if (src.length > MAX_URL_LENGTH || !/^https?:\/\//i.test(src)) return false
  try {
    const url = new URL(src)
    return url.hostname !== '' && !url.username && !url.password
  } catch {
    return false
  }
}

/** Whether the address is already one of wsrv.nl's (so it must not be wrapped again). */
export function isWsrvUrl(src: string): boolean {
  try {
    const { hostname } = new URL(src)
    return hostname === 'wsrv.nl' || hostname === 'images.weserv.nl'
  } catch {
    return false
  }
}

function size(value: number | undefined, label: string): number | undefined {
  if (value === undefined) return undefined
  if (!Number.isFinite(value) || value < 1 || value > MAX_SIZE) throw new RangeError(`${label} must be from 1 to ${MAX_SIZE}, got ${value}`)
  return Math.round(value)
}

/**
 * The image through wsrv.nl, never enlarged (`we`), WebP at quality 75 unless told otherwise. Returns
 * null when `src` isn't a plain http(s) address (the caller shows its placeholder), and an https
 * wsrv.nl address as it is. The source is URL-encoded as the one `url` parameter. Throws a RangeError
 * on a size, quality or fallback out of range (a bug in the caller, not in the data).
 */
export function wsrvUrl(src: string | null | undefined, options: ImageOptions = {}): string | null {
  if (!src) return null
  const source = src.trim()
  if (isWsrvUrl(source)) return /^https:\/\//i.test(source) ? source : null
  if (!isProxyableSource(source)) return null

  const ratio = options.dpr ?? 1
  const width = size(options.width, 'width')
  const height = size(options.height, 'height')
  const quality = options.quality ?? 75
  if (!Number.isInteger(quality) || quality < 1 || quality > 100) throw new RangeError(`quality must be from 1 to 100, got ${quality}`)

  const params = new URLSearchParams({ url: source })
  if (width) params.set('w', String(Math.min(MAX_SIZE, width * ratio)))
  if (height) {
    params.set('h', String(Math.min(MAX_SIZE, height * ratio)))
    params.set('fit', options.fit ?? 'cover')
  } else if (options.fit) params.set('fit', options.fit)
  if (options.align) params.set('a', options.align)
  params.set('q', String(quality))
  params.set('output', options.format ?? 'webp')
  // `we`: without enlargement, a small original is never stretched.
  let query = `${params.toString()}&we`
  const fallback = options.fallback ?? 'source'
  if (fallback === 'source') query += '&default=1'
  else if (fallback !== 'none') {
    if (!isProxyableSource(fallback)) throw new RangeError('fallback must be "source", "none" or an http(s) address')
    query += `&default=${encodeURIComponent(fallback)}`
  }
  return `${WSRV_ORIGIN}/?${query}`
}

/** `<1x url> 1x, <2x url> 2x` for an image shown at `options.width` CSS pixels; null when `src` can't be proxied. */
export function wsrvSrcSet(src: string | null | undefined, options: ImageOptions = {}): string | null {
  const one = wsrvUrl(src, { ...options, dpr: 1 })
  const two = wsrvUrl(src, { ...options, dpr: 2 })
  if (!one || !two) return null
  return one === two ? one : `${one} 1x, ${two} 2x`
}

/**
 * What an `<img>` needs: `src` (the 2x file, the largest) and `srcset` (1x and 2x). An existing wsrv.nl
 * address comes back as `src` alone. Null when `src` isn't a plain http(s) address.
 */
export function sizedImage(src: string | null | undefined, options: ImageOptions = {}): SizedImage | null {
  const one = wsrvUrl(src, { ...options, dpr: 1 })
  const two = wsrvUrl(src, { ...options, dpr: 2 })
  if (!one || !two) return null
  if (one === two) return { src: one, srcset: undefined }
  return { src: two, srcset: `${one} 1x, ${two} 2x` }
}
