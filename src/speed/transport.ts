/** What every Speed feature client shares: the checked settings, the gRPC-Web transport and the error mapping. */
import { Code, ConnectError, type Interceptor, type Transport } from '@connectrpc/connect'
import { createGrpcWebTransport } from '@connectrpc/connect-web'
import { SpeedError, type SpeedErrorCode } from './errors'
import { CircuitBreaker, type OnFallback } from './fallback'

export const DEFAULT_TIMEOUT_MS = 1500

/** The settings every Speed client takes. */
export type SpeedClientOptions = {
  /**
   * Speed's base address (`SPEED_URL`): `https://…`, or `http://` on localhost for development.
   * Unset or empty (an app shipping before Speed is live), every call returns its fallback at once.
   */
  url?: string | undefined
  /** The app's key (`SPEED_TOKEN`), sent as `authorization: Bearer …`. A secret: server-side only. Unset: as for `url`. */
  token?: string | undefined
  /** How long a call may take, in milliseconds. 1500 by default. No call is retried. */
  timeoutMs?: number
  /** Hears each fallback (`timeout`, `error`, `breaker-open`, `not-configured`), to count them. */
  onFallback?: OnFallback
  /** The circuit breaker's settings, or a breaker to share. One per client by default. */
  breaker?: CircuitBreaker
  /** The fetch to call through. The runtime's own by default; tests pass a fake. */
  fetch?: typeof globalThis.fetch
}

/** A client's checked settings. `transport` is null when Speed isn't set up for the app yet. */
export type SpeedConnection = {
  transport: Transport | null
  timeoutMs: number
  breaker: CircuitBreaker
  onFallback: OnFallback | undefined
}

const CODES: Partial<Record<Code, SpeedErrorCode>> = {
  [Code.DeadlineExceeded]: 'timeout',
  [Code.Canceled]: 'canceled',
  [Code.Unauthenticated]: 'unauthenticated',
  [Code.PermissionDenied]: 'forbidden',
  [Code.InvalidArgument]: 'invalid_input',
  [Code.OutOfRange]: 'invalid_input',
  [Code.FailedPrecondition]: 'invalid_input',
  [Code.ResourceExhausted]: 'rate_limited',
  [Code.Unavailable]: 'unavailable',
}

/** A Connect error, or anything else a call threw, as a SpeedError. */
export function toSpeedError(error: unknown): SpeedError {
  if (error instanceof SpeedError) return error
  const connect = ConnectError.from(error)
  return new SpeedError(CODES[connect.code] ?? 'failed', `Speed: ${connect.rawMessage || Code[connect.code]}`, { cause: error })
}

/** The base address, checked: HTTPS, or plain HTTP on the machine itself; no user name, password, query or fragment. */
function baseUrl(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new SpeedError('failed', 'Speed: url is not an address')
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
    throw new SpeedError('failed', 'Speed: url must use https (http only on localhost)')
  if (url.username || url.password || url.search || url.hash)
    throw new SpeedError('failed', 'Speed: url must not carry a user name, password, query or fragment')
  return url.href.replace(/\/+$/, '')
}

/**
 * The fetch the transport calls. Connect asks for `redirect: 'error'`, which Cloudflare Workers refuse
 * before any request is sent unless the Worker sets the `fetch_redirect_error` flag (on by default only
 * from the 2026-12-22 compatibility date). So the request goes out with `redirect: 'manual'`, and a
 * redirect is refused here: the token is never sent on to another address, on any runtime. The
 * runtime's fetch is looked up at call time and called as a plain function (no `this` to lose on Workers).
 */
function noRedirects(given: typeof globalThis.fetch | undefined): typeof globalThis.fetch {
  const send = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const fetch = given ?? globalThis.fetch
    const response = await fetch(input, { ...init, redirect: 'manual' })
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      await response.body?.cancel()
      throw new ConnectError(`Speed answered with a redirect (${response.status})`, Code.Unavailable)
    }
    return response
  }
  // Typed as the runtime's fetch (Bun's carries extra members such as `preconnect`).
  return Object.assign(send, globalThis.fetch)
}

/** Checks the settings and builds the transport. Throws a SpeedError on settings that are set but unsafe. */
export function connect(options: SpeedClientOptions): SpeedConnection {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  if (!(timeoutMs > 0 && timeoutMs <= 60_000)) throw new SpeedError('failed', 'Speed: timeoutMs must be between 1 and 60000')
  const common = { timeoutMs, breaker: options.breaker ?? new CircuitBreaker(), onFallback: options.onFallback }
  const url = options.url?.trim()
  const token = options.token?.trim()
  if (!url || !token) return { ...common, transport: null }
  const base = baseUrl(url)
  // Printable ASCII only: no spaces, no control characters (header injection), nothing a header can't carry.
  if (/[^\x21-\x7e]/.test(token)) throw new SpeedError('failed', 'Speed: token must be printable ASCII without spaces')
  const auth: Interceptor = (next) => (request) => {
    request.header.set('authorization', `Bearer ${token}`)
    return next(request)
  }
  const transport = createGrpcWebTransport({
    baseUrl: base,
    fetch: noRedirects(options.fetch),
    interceptors: [auth],
    defaultTimeoutMs: timeoutMs,
  })
  return { ...common, transport }
}

/**
 * Runs one call with its own deadline as well as Connect's, so it ends on time even with a fetch that
 * ignores the abort signal. Throws a SpeedError.
 */
export async function callSpeed<T>(
  timeoutMs: number,
  signal: AbortSignal | undefined,
  call: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController()
  const stop = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', stop, { once: true })
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new SpeedError('timeout', 'Speed: no answer in time')
      controller.abort(error)
      reject(error)
    }, timeoutMs)
  })
  try {
    if (signal?.aborted) throw new SpeedError('canceled', 'Speed: canceled before the call')
    return await Promise.race([call(controller.signal), deadline])
  } catch (error) {
    throw toSpeedError(error)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

/** A URL Speed returned for an image: HTTPS, no user name or password. */
export function checkImageUrl(raw: string): string {
  let url: URL | undefined
  try {
    url = new URL(raw)
  } catch {
    url = undefined
  }
  if (url?.protocol !== 'https:' || url.username || url.password)
    throw new SpeedError('bad_response', 'Speed: the answer has no HTTPS image address')
  return url.href
}
