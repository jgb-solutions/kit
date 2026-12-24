/**
 * Speed's HTTP API client, typed from Speed's own OpenAPI spec (openapi/speed.json, copied from the
 * service): openapi-fetch over the runtime's fetch, so it runs on Cloudflare Workers, Bun and Node.
 *
 * Every call has Speed's failover: it never throws, never waits past its deadline (1.5 s by default, no
 * retries) and goes through a circuit breaker per client. With no SPEED_URL or SPEED_TOKEN yet, every
 * call answers `{ ok: false, reason: 'not-configured' }` at once, so an app can ship before Speed is live.
 *
 *   import { createSpeedClient } from '@jgb-solutions/kit/speed/client'
 *   const speed = createSpeedClient({ url: env.SPEED_URL, token: env.SPEED_TOKEN })
 *   const sent = await speed.sendPush({ tokens, title: 'New episode', body: 'Listen now' })
 *   if (!sent.ok) log.warn('push not queued', sent.reason)
 *
 * Needs openapi-fetch and effect (optional peers). See docs/speed.md.
 */
import type { SpeedError } from './errors'
import type { FallbackReason } from './fallback'
import { outcomeOf, reasonOf } from './guard'
import { makeHttp } from './http'
import type { Answer, NewPush, Queued, SpeedApi, SpeedClientOptions } from './api'

export { SpeedError, type SpeedErrorCode } from './errors'
export { CircuitBreaker, type CircuitBreakerOptions, type FallbackReason, type OnFallback } from './fallback'
export { DEFAULT_TIMEOUT_MS } from './settings'
export type { components, NewPush, paths, Queued, SpeedApi, SpeedClientOptions } from './api'

/** A Speed call's answer: its data, or why there is none. Never thrown. */
export type SpeedResult<T> = { ok: true; data: T } | { ok: false; reason: FallbackReason; error?: SpeedError }

export type SpeedClient = {
  /** False until both `url` and `token` are set: every call then answers `not-configured`. */
  readonly configured: boolean
  /**
   * Queues one push to up to 500 FCM device tokens; `data.job_id` names the job that sends it. A timeout
   * doesn't prove the push wasn't queued: don't resend it on `timeout` unless a duplicate is harmless.
   */
  sendPush(push: NewPush, options?: { signal?: AbortSignal }): Promise<SpeedResult<Queued>>
  /**
   * Any typed call, with the same deadline, breaker and error mapping:
   * `speed.call((api, signal) => api.POST('/api/v1/…', { body, signal }))`.
   */
  call<T>(send: (api: SpeedApi, signal: AbortSignal) => Promise<Answer<T>>, options?: { signal?: AbortSignal }): Promise<SpeedResult<T>>
}

/** Checks the settings and builds the client. Throws a SpeedError on settings that are set but unsafe. */
export function createSpeedClient(options: SpeedClientOptions = {}): SpeedClient {
  const http = makeHttp(options)
  const answer = async <T>(
    effect: ReturnType<typeof http.call<T>>,
    options: { signal?: AbortSignal } | undefined,
  ): Promise<SpeedResult<T>> => {
    const outcome = await outcomeOf(effect, http.configured ? options?.signal : undefined)
    if (outcome.ok) return { ok: true, data: outcome.value }
    http.count(outcome.problem)
    return { ok: false, ...reasonOf(outcome.problem) }
  }
  return {
    configured: http.configured,
    call: async (send, options) => answer(http.call(send), options),
    sendPush: async (push, options) => answer(http.sendPush(push), options),
  }
}
