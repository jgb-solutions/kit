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
 * Needs openapi-fetch (an optional peer). See docs/speed.md.
 */
import createClient, { type Client } from 'openapi-fetch'
import { SpeedError, type SpeedErrorCode } from './errors'
import { CircuitBreaker, type FallbackReason, type OnFallback } from './fallback'
import type { components, paths } from './gen/openapi'
import { checkBaseUrl, checkHeaderSecret, checkTimeout } from './settings'

export { SpeedError, type SpeedErrorCode } from './errors'
export { CircuitBreaker, type CircuitBreakerOptions, type FallbackReason, type OnFallback } from './fallback'
export { DEFAULT_TIMEOUT_MS } from './settings'
export type { components, paths }

export type NewPush = components['schemas']['NewPush']
export type Queued = components['schemas']['Queued']
/** Speed's typed API, for endpoints the client has no helper for yet (use it through `call`). */
export type SpeedApi = Client<paths>

/** A Speed call's answer: its data, or why there is none. Never thrown. */
export type SpeedResult<T> = { ok: true; data: T } | { ok: false; reason: FallbackReason; error?: SpeedError }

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
type Answer<T> = { data?: T; error?: unknown; response: Response }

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

const STATUS: Record<number, SpeedErrorCode> = {
  400: 'invalid_input',
  401: 'unauthenticated',
  403: 'forbidden',
  413: 'invalid_input',
  422: 'invalid_input',
  429: 'rate_limited',
  502: 'unavailable',
  503: 'unavailable',
  504: 'unavailable',
}

/** An error answer as a SpeedError: the status and Speed's own message, never the request's headers. */
function statusError(response: Response, body: unknown): SpeedError {
  const code = STATUS[response.status] ?? 'failed'
  const message = typeof body === 'object' && body !== null && 'message' in body && typeof body.message === 'string' ? body.message : ''
  return new SpeedError(code, `Speed: ${response.status}${message ? ` ${message.slice(0, 200)}` : ''}`)
}

/**
 * The fetch openapi-fetch calls. Redirects are refused (`redirect: 'manual'`, then an error), so the
 * token is never sent on to another address; the runtime's fetch is looked up at call time.
 */
function noRedirects(given: typeof globalThis.fetch | undefined) {
  return async (request: Request): Promise<Response> => {
    const fetch = given ?? globalThis.fetch
    const response = await fetch(new Request(request, { redirect: 'manual' }))
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      await response.body?.cancel()
      throw new SpeedError('unavailable', `Speed: answered with a redirect (${response.status})`)
    }
    return response
  }
}

/** Checks the settings and builds the client. Throws a SpeedError on settings that are set but unsafe. */
export function createSpeedClient(options: SpeedClientOptions = {}): SpeedClient {
  const timeoutMs = checkTimeout(options.timeoutMs)
  const breaker = options.breaker ?? new CircuitBreaker()
  const url = options.url?.trim()
  const token = options.token?.trim()
  let api: SpeedApi | null = null
  if (url && token) {
    const headers: Record<string, string> = { authorization: `Bearer ${checkHeaderSecret(token, 'token')}`, accept: 'application/json' }
    if (options.access) {
      headers['cf-access-client-id'] = checkHeaderSecret(options.access.clientId, 'access.clientId')
      headers['cf-access-client-secret'] = checkHeaderSecret(options.access.clientSecret, 'access.clientSecret')
    }
    api = createClient<paths>({ baseUrl: checkBaseUrl(url), headers, fetch: noRedirects(options.fetch) })
  }

  const failed = <T>(reason: FallbackReason, error?: SpeedError): SpeedResult<T> => {
    try {
      options.onFallback?.(reason, error)
    } catch {
      // A counter that throws must not break the caller.
    }
    return error ? { ok: false, reason, error } : { ok: false, reason }
  }

  async function call<T>(
    send: (api: SpeedApi, signal: AbortSignal) => Promise<Answer<T>>,
    callOptions: { signal?: AbortSignal } = {},
  ): Promise<SpeedResult<T>> {
    if (!api) return failed('not-configured')
    const outer = callOptions.signal
    if (outer?.aborted) return failed('error', new SpeedError('canceled', 'Speed: canceled before the call'))
    if (!breaker.allow()) return failed('breaker-open')

    const controller = new AbortController()
    const stop = () => controller.abort(new SpeedError('canceled', 'Speed: canceled'))
    outer?.addEventListener('abort', stop, { once: true })
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => {
        controller.abort(new SpeedError('timeout', 'Speed: no answer in time'))
        resolve('timeout')
      }, timeoutMs)
    })
    try {
      const outcome = await Promise.race([
        deadline,
        send(api, controller.signal).then(
          (answer) => ({ answer }),
          (error: unknown) => ({
            error:
              error instanceof SpeedError
                ? error
                : controller.signal.aborted && controller.signal.reason instanceof SpeedError
                  ? controller.signal.reason
                  : new SpeedError('failed', 'Speed: the call failed', { cause: error }),
          }),
        ),
      ])
      if (outcome === 'timeout') {
        breaker.failure()
        return failed('timeout', new SpeedError('timeout', 'Speed: no answer in time'))
      }
      if ('error' in outcome) {
        // The caller's own cancel says nothing about Speed's health.
        if (outcome.error.code !== 'canceled') breaker.failure()
        return failed(outcome.error.code === 'timeout' ? 'timeout' : 'error', outcome.error)
      }
      const { data, error, response } = outcome.answer
      if (!response.ok || data === undefined) {
        const speedError = response.ok
          ? new SpeedError('bad_response', `Speed: ${response.status} with no body`)
          : statusError(response, error)
        // Input Speed refused, a wrong token or a limit: Speed itself is up.
        if (response.status >= 500 || speedError.code === 'bad_response') breaker.failure()
        else breaker.success()
        return failed('error', speedError)
      }
      breaker.success()
      return { ok: true, data }
    } finally {
      clearTimeout(timer)
      outer?.removeEventListener('abort', stop)
    }
  }

  return {
    configured: api !== null,
    call,
    async sendPush(push, sendOptions) {
      const result = await call((client, signal) => client.POST('/api/v1/pushes', { body: push, signal }), sendOptions)
      if (result.ok && typeof result.data.job_id !== 'string') {
        breaker.failure()
        return failed('error', new SpeedError('bad_response', 'Speed: the answer has no job id'))
      }
      return result
    },
  }
}
