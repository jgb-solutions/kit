/**
 * What every Speed feature does when Speed can't answer: the page still gets an image, at once.
 * `withFallback` never throws and never waits past its deadline; a `CircuitBreaker` stops calling a
 * Speed that keeps failing, so a down Speed adds no time to page views.
 */
import { SpeedError } from './errors'

/** An image Speed made, or the fallback that stands in for it. */
export type SpeedImage = {
  url: string
  width: number
  height: number
  /**
   * False for a fallback. Cache a fallback for at most `FALLBACK_TTL_SECONDS`, never as the real
   * answer, so Speed's image replaces it as soon as Speed is back.
   */
  fromSpeed: boolean
}

/**
 * What to show instead: an image of the app's own (its default card, or its logo on its brand colour)
 * or a solid colour, drawn as a tiny inline SVG. Colours suit images inside the app's own pages; social
 * networks don't read `data:` URLs, so share images (og:image) need a URL.
 */
export type Fallback = { url: string; width: number; height: number } | { color: string; width: number; height: number }

/**
 * Why a fallback was used. `timeout`: Speed didn't answer in time. `error`: Speed answered with an
 * error. `breaker-open`: Speed failed too often lately, so it wasn't called. `not-configured`: the app
 * has no SPEED_URL or SPEED_TOKEN yet.
 */
export type FallbackReason = 'timeout' | 'error' | 'breaker-open' | 'not-configured'

/** Hears each fallback, to count them. The error never holds the token. */
export type OnFallback = (reason: FallbackReason, error?: SpeedError) => void

/** How long a fallback may stay in an app's cache, in seconds. */
export const FALLBACK_TTL_SECONDS = 60

const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i

/** A solid colour as an image: an inline SVG of that size. Only hex colours (`#rgb`, `#rrggbb`, with alpha). */
export function colorImage(color: string, width: number, height: number): string {
  if (!HEX_COLOR.test(color)) throw new SpeedError('invalid_input', 'Speed: a fallback colour is a hex colour such as #1f6feb')
  if (!isSize(width) || !isSize(height)) throw new SpeedError('invalid_input', 'Speed: a fallback size is a whole number of pixels')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${color}"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

function isSize(value: number): boolean {
  return Number.isInteger(value) && value > 0 && value <= 10_000
}

/** The fallback as an image. Never throws: a colour or size that isn't valid gives a grey 1200×630. */
function fallbackImage(fallback: Fallback): SpeedImage {
  const { width, height } = fallback
  if (!('color' in fallback)) return { url: fallback.url, width, height, fromSpeed: false }
  try {
    return { url: colorImage(fallback.color, width, height), width, height, fromSpeed: false }
  } catch {
    return { url: colorImage('#808080', 1200, 630), width: 1200, height: 630, fromSpeed: false }
  }
}

export type CircuitBreakerOptions = {
  /** Failures within `windowMs` that open the circuit. 3 by default. */
  failures?: number
  /** 30 000 by default. */
  windowMs?: number
  /** How long an open circuit skips Speed before one trial call. 30 000 by default. */
  openMs?: number
  /** The clock, in milliseconds. `Date.now` by default; tests pass a fake. */
  now?: () => number
}

/**
 * Stops calling Speed after repeated failures: after 3 failures in 30 s it stays open for 30 s (every
 * call gets the fallback at once), then lets one trial call through. A success closes it, a failure
 * opens it again. One per client, so per Worker isolate or per Bun process.
 */
export class CircuitBreaker {
  readonly #failures: number
  readonly #windowMs: number
  readonly #openMs: number
  readonly #now: () => number
  #recent: number[] = []
  #openUntil = 0
  #trial = false

  constructor(options: CircuitBreakerOptions = {}) {
    this.#failures = options.failures ?? 3
    this.#windowMs = options.windowMs ?? 30_000
    this.#openMs = options.openMs ?? 30_000
    this.#now = options.now ?? Date.now
  }

  /** `closed`: calls go through. `open`: skipped. `half-open`: one trial call may go (or is out). */
  get state(): 'closed' | 'open' | 'half-open' {
    if (this.#openUntil === 0) return 'closed'
    return this.#now() < this.#openUntil ? 'open' : 'half-open'
  }

  /** Whether a call may go to Speed now. In half-open, only the first caller gets true. */
  allow(): boolean {
    const state = this.state
    if (state === 'closed') return true
    if (state === 'open' || this.#trial) return false
    this.#trial = true
    return true
  }

  success(): void {
    this.#recent = []
    this.#openUntil = 0
    this.#trial = false
  }

  failure(): void {
    const now = this.#now()
    if (this.#trial || this.#openUntil !== 0) {
      // The trial failed: open again.
      this.#trial = false
      this.#openUntil = now + this.#openMs
      return
    }
    this.#recent = this.#recent.filter((at) => now - at < this.#windowMs)
    this.#recent.push(now)
    if (this.#recent.length >= this.#failures) {
      this.#recent = []
      this.#openUntil = now + this.#openMs
    }
  }
}

export type WithFallbackOptions = {
  /** The most this may take, in milliseconds. The call is aborted then and the fallback returned. */
  timeoutMs: number
  breaker?: CircuitBreaker | undefined
  onFallback?: OnFallback | undefined
}

/**
 * Speed's image, or the fallback when Speed is slow, failing, skipped by the breaker or not set up.
 * Never throws and never waits past `timeoutMs`. `call` gets a signal that aborts at the deadline.
 * Speed refusing the input (`invalid_input`) gives the fallback too, without counting against Speed.
 */
export async function withFallback(
  call: ((signal: AbortSignal) => Promise<{ url: string; width: number; height: number }>) | null,
  fallback: Fallback,
  options: WithFallbackOptions,
): Promise<SpeedImage> {
  const fallBack = (reason: FallbackReason, error?: SpeedError): SpeedImage => {
    try {
      options.onFallback?.(reason, error)
    } catch {
      // A counter that throws must not break the page.
    }
    return fallbackImage(fallback)
  }
  if (!call) return fallBack('not-configured')
  const { breaker } = options
  if (breaker && !breaker.allow()) return fallBack('breaker-open')

  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => {
      controller.abort(new SpeedError('timeout', 'Speed: no answer in time'))
      resolve('timeout')
    }, options.timeoutMs)
  })
  try {
    const outcome = await Promise.race([
      deadline,
      call(controller.signal).then(
        (image) => ({ image }),
        (error: unknown) => ({
          error: error instanceof SpeedError ? error : new SpeedError('failed', 'Speed: the call failed', { cause: error }),
        }),
      ),
    ])
    if (outcome === 'timeout') {
      breaker?.failure()
      return fallBack('timeout', new SpeedError('timeout', 'Speed: no answer in time'))
    }
    if ('error' in outcome) {
      if (outcome.error.code === 'invalid_input') breaker?.success()
      else breaker?.failure()
      return fallBack(outcome.error.code === 'timeout' ? 'timeout' : 'error', outcome.error)
    }
    breaker?.success()
    const { url, width, height } = outcome.image
    return { url, width, height, fromSpeed: true }
  } finally {
    clearTimeout(timer)
  }
}
