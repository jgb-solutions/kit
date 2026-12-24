/** What every Speed call goes through: the circuit breaker, one deadline, no second try. For servers only: it brings Effect. */
import { Cause, Data, Effect, Exit } from 'effect'
import { SpeedError } from './errors'
import type { CircuitBreaker, FallbackReason } from './fallback'

/** The app has no SPEED_URL or SPEED_TOKEN yet. Nothing was sent. */
export class SpeedNotConfigured extends Data.TaggedError('SpeedNotConfigured')<{ readonly message: string }> {}
/** Speed failed too often lately, so it wasn't called. */
export class SpeedSkipped extends Data.TaggedError('SpeedSkipped')<{ readonly message: string }> {}
/** No answer in time. What was asked may still have been done. */
export class SpeedTimedOut extends Data.TaggedError('SpeedTimedOut')<{ readonly message: string }> {}
/** The call failed, or Speed refused it: `error.code` says which. The message never holds the token. */
export class SpeedFailed extends Data.TaggedError('SpeedFailed')<{ readonly message: string; readonly error: SpeedError }> {}

export type SpeedProblem = SpeedNotConfigured | SpeedSkipped | SpeedTimedOut | SpeedFailed

export const notConfigured = () => new SpeedNotConfigured({ message: 'Speed: SPEED_URL or SPEED_TOKEN is not set' })
export const failedWith = (error: SpeedError) => new SpeedFailed({ message: error.message, error })
const timedOut = () => new SpeedTimedOut({ message: 'Speed: no answer in time' })

export type Guard = {
  timeoutMs: number
  breaker?: CircuitBreaker | undefined
  /** Whether Speed is up although the call failed, such as input it refused. */
  stillUp: (error: SpeedError) => boolean
}

/** One call under a deadline. The signal aborts when the time is up or the Effect is stopped; nobody waits for the call to notice. */
const attempt = <A>(send: (signal: AbortSignal) => Promise<A>, timeoutMs: number): Effect.Effect<A, SpeedTimedOut | SpeedFailed> =>
  Effect.tryPromise({
    try: send,
    catch: (error) => {
      const known = error instanceof SpeedError ? error : new SpeedError('failed', 'Speed: the call failed', { cause: error })
      return known.code === 'timeout' ? timedOut() : failedWith(known)
    },
  }).pipe(Effect.timeoutOrElse({ duration: timeoutMs, orElse: () => Effect.fail(timedOut()) }))

/** One call, if the breaker lets it, and the breaker told how it went whatever happens. */
export const guarded = <A>(
  send: (signal: AbortSignal) => Promise<A>,
  { timeoutMs, breaker, stillUp }: Guard,
): Effect.Effect<A, SpeedSkipped | SpeedTimedOut | SpeedFailed> =>
  breaker
    ? Effect.acquireUseRelease(
        Effect.suspend(() =>
          breaker.allow() ? Effect.void : Effect.fail(new SpeedSkipped({ message: 'Speed: skipped, it failed too often lately' })),
        ),
        () => attempt(send, timeoutMs),
        (_, exit) => Effect.sync(() => tell(breaker, exit, stillUp)),
      )
    : attempt(send, timeoutMs)

function tell(breaker: CircuitBreaker, exit: Exit.Exit<unknown, SpeedTimedOut | SpeedFailed>, stillUp: Guard['stillUp']): void {
  if (Exit.isSuccess(exit)) return breaker.success()
  // Stopped by the caller: it says nothing about Speed's health
  if (Cause.hasInterruptsOnly(exit.cause)) return breaker.cancel()
  const problem = Cause.findErrorOption(exit.cause)
  if (problem._tag === 'Some' && problem.value._tag === 'SpeedFailed') {
    if (problem.value.error.code === 'canceled') return breaker.cancel()
    if (stillUp(problem.value.error)) return breaker.success()
  }
  breaker.failure()
}

/** A problem as kit/speed's promises say it. */
export function reasonOf(problem: SpeedProblem): { reason: FallbackReason; error?: SpeedError } {
  switch (problem._tag) {
    case 'SpeedNotConfigured':
      return { reason: 'not-configured' }
    case 'SpeedSkipped':
      return { reason: 'breaker-open' }
    case 'SpeedTimedOut':
      return { reason: 'timeout', error: new SpeedError('timeout', problem.message) }
    case 'SpeedFailed':
      return { reason: 'error', error: problem.error }
  }
}

export type Outcome<A> = { ok: true; value: A } | { ok: false; problem: SpeedProblem }

/** Runs it for a caller without Effect. Never rejects: a cancelled call is a `canceled` failure. */
export async function outcomeOf<A>(effect: Effect.Effect<A, SpeedProblem>, signal?: AbortSignal): Promise<Outcome<A>> {
  if (signal?.aborted) return { ok: false, problem: failedWith(new SpeedError('canceled', 'Speed: canceled before the call')) }
  const exit = await Effect.runPromiseExit(effect, signal ? { signal } : {})
  if (Exit.isSuccess(exit)) return { ok: true, value: exit.value }
  if (Cause.hasInterruptsOnly(exit.cause)) return { ok: false, problem: failedWith(new SpeedError('canceled', 'Speed: canceled')) }
  const problem = Cause.findErrorOption(exit.cause)
  if (problem._tag === 'Some') return { ok: false, problem: problem.value }
  return { ok: false, problem: failedWith(new SpeedError('failed', 'Speed: the call failed', { cause: Cause.squash(exit.cause) })) }
}

/** Tells an app's counter. One that throws must not break the page. */
export function count(onFallback: ((reason: FallbackReason, error?: SpeedError) => void) | undefined, problem: SpeedProblem): void {
  const { reason, error } = reasonOf(problem)
  try {
    onFallback?.(reason, error)
  } catch {
    // Not the caller's business
  }
}
