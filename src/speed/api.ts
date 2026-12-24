/** What an app sees of Speed's HTTP client: types alone, and no Effect in them. */
import type { Client } from 'openapi-fetch'
import type { CircuitBreaker, OnFallback } from './fallback'
import type { components, paths } from './gen/openapi'

export type { components, paths }
export type NewPush = components['schemas']['NewPush']
export type Queued = components['schemas']['Queued']
/** Speed's typed API, for endpoints the client has no helper for yet (use it through `call`). */
export type SpeedApi = Client<paths>

export type SpeedClientOptions = {
  /**
   * Speed's base address (`SPEED_URL`): `https://…`, or `http://` on localhost for development.
   * Unset or empty, every call answers `not-configured` at once.
   */
  url?: string | undefined
  /** The app's key (`SPEED_TOKEN`), sent as `authorization: Bearer …`. A secret: server-side only. Unset: as for `url`. */
  token?: string | undefined
  /**
   * A Cloudflare Access service token, for a Speed reached through an Access-protected hostname: sent as
   * `CF-Access-Client-Id` and `CF-Access-Client-Secret`. Leave it out inside the private network.
   */
  access?: { clientId: string; clientSecret: string } | undefined
  /** How long a call may take, in milliseconds. 1500 by default. No call is retried. */
  timeoutMs?: number
  /** Hears each failed call (`timeout`, `error`, `breaker-open`, `not-configured`), to count them. */
  onFallback?: OnFallback
  /** The circuit breaker's settings, or a breaker to share. One per client by default. */
  breaker?: CircuitBreaker
  /** The fetch to call through. The runtime's own by default; tests pass a fake. */
  fetch?: typeof globalThis.fetch
}

/** What a typed call returns (openapi-fetch's `{ data, error, response }`). */
export type Answer<T> = { data?: T; error?: unknown; response: Response }
