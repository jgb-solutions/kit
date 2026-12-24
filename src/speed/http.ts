/** Speed's HTTP API, once, for both ways in: kit/speed/client's promises and kit/speed/client/effect. */
import { Effect } from 'effect'
import createClient, { type Client } from 'openapi-fetch'
import { SpeedError, type SpeedErrorCode } from './errors'
import { CircuitBreaker, type OnFallback } from './fallback'
import type { components, paths } from './gen/openapi'
import { count, guarded, notConfigured, type SpeedProblem } from './guard'
import { checkBaseUrl, checkHeaderSecret, checkTimeout } from './settings'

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

/** An answer Speed gave while it is up: input it refused, a wrong token, a limit. */
class Refused extends SpeedError {}

export type Http = {
  readonly configured: boolean
  count: (problem: SpeedProblem) => void
  call: <T>(send: (api: SpeedApi, signal: AbortSignal) => Promise<Answer<T>>, check?: (data: T) => void) => Effect.Effect<T, SpeedProblem>
  sendPush: (push: NewPush) => Effect.Effect<Queued, SpeedProblem>
}

/** Checks the settings. Throws a SpeedError on settings that are set but unsafe. */
export function makeHttp(options: SpeedClientOptions): Http {
  const timeoutMs = checkTimeout(options.timeoutMs)
  const breaker = options.breaker ?? new CircuitBreaker()
  const api = connectHttp(options)

  const call: Http['call'] = (send, check) => {
    if (!api) return Effect.fail(notConfigured())
    return guarded(
      async (signal) => {
        const { data, error, response } = await send(api, signal)
        if (!response.ok) {
          const refused = statusError(response, error)
          throw response.status >= 500 ? refused : new Refused(refused.code, refused.message)
        }
        if (data === undefined) throw new SpeedError('bad_response', `Speed: ${response.status} with no body`)
        check?.(data)
        return data
      },
      { timeoutMs, breaker, stillUp: (error) => error instanceof Refused },
    )
  }
  return {
    configured: api !== null,
    count: (problem) => count(options.onFallback, problem),
    call,
    sendPush: (push) =>
      call(
        (client, signal) => client.POST('/api/v1/pushes', { body: push, signal }),
        ({ job_id }) => {
          if (typeof job_id !== 'string') throw new SpeedError('bad_response', 'Speed: the answer has no job id')
        },
      ),
  }
}

function connectHttp(options: SpeedClientOptions): SpeedApi | null {
  const url = options.url?.trim()
  const token = options.token?.trim()
  if (!url || !token) return null
  const headers: Record<string, string> = { authorization: `Bearer ${checkHeaderSecret(token, 'token')}`, accept: 'application/json' }
  if (options.access) {
    headers['cf-access-client-id'] = checkHeaderSecret(options.access.clientId, 'access.clientId')
    headers['cf-access-client-secret'] = checkHeaderSecret(options.access.clientSecret, 'access.clientSecret')
  }
  return createClient<paths>({ baseUrl: checkBaseUrl(url), headers, fetch: noRedirects(options.fetch) })
}
