/**
 * kit/speed/client/effect: Speed's HTTP API for a server written with Effect. kit/speed/client runs these same calls and answers with
 * promises. One deadline, no second try, and a circuit breaker per client: make the client once.
 */
import type { Effect, Redacted } from 'effect'
import type { SpeedProblem } from '../guard'
import type { Answer, NewPush, Queued, SpeedApi, SpeedClientOptions } from '../api'
import { makeHttp } from '../http'
import { checked, type SpeedSettings } from '../settings-effect'

export { SpeedError, type SpeedErrorCode } from '../errors'
export { CircuitBreaker } from '../fallback'
export { SpeedFailed, SpeedNotConfigured, type SpeedProblem, SpeedSkipped, SpeedTimedOut } from '../guard'
export { SpeedMisconfigured } from '../settings-effect'
export type { NewPush, Queued, SpeedApi } from '../api'

export type SpeedOptions = Omit<SpeedClientOptions, 'token' | 'onFallback'> & {
  /** The app's key (`SPEED_TOKEN`). Unset, every call fails with SpeedNotConfigured at once. */
  token?: Redacted.Redacted<string> | undefined
}

export type Speed = {
  /** Queues one push to up to 500 device tokens. After SpeedTimedOut it may be queued all the same: sending it again can send it twice. */
  readonly sendPush: (push: NewPush) => Effect.Effect<Queued, SpeedProblem>
  /** Any typed call: `speed.call((api, signal) => api.POST('/api/v1/…', { body, signal }))`. */
  readonly call: <T>(send: (api: SpeedApi, signal: AbortSignal) => Promise<Answer<T>>) => Effect.Effect<T, SpeedProblem>
}

/** Checks the settings and makes the client. */
export const makeSpeed = (options: SpeedOptions = {}): SpeedSettings<Speed> =>
  checked(options.token, (token) => {
    const http = makeHttp({ ...options, token })
    return { sendPush: http.sendPush, call: (send) => http.call(send) }
  })
