/** What every Speed call goes through: the circuit breaker, one deadline, no second try. For servers only: it brings Effect. */
import { Cause, Data, Effect, Exit } from 'effect'
import { SpeedError } from './errors'
import type { CircuitBreaker, FallbackReason, OnFallback } from './fallback'

/** The app has no SPEED_URL or SPEED_TOKEN yet. Nothing was sent. */
export class SpeedNotConfigured extends Data.TaggedError('SpeedNotConfigured')<{ readonly message: string }> {}
/** Speed failed too often lately, so it wasn't called. */
export class SpeedSkipped extends Data.TaggedError('SpeedSkipped')<{ readonly message: string }> {}
/** No answer in time. What was asked may still have been done. */
export class SpeedTimedOut extends Data.TaggedError('SpeedTimedOut')<{ readonly message: string; readonly error: SpeedError }> {}
/** The call failed, or Speed refused it: `error.code` says which. The message never holds the token. */
export class SpeedFailed extends Data.TaggedError('SpeedFailed')<{ readonly message: string; readonly error: SpeedError }> {}

export type SpeedProblem = SpeedNotConfigured | SpeedSkipped | SpeedTimedOut | SpeedFailed

export const notConfigured = () => new SpeedNotConfigured({ message: 'Speed: SPEED_URL or SPEED_TOKEN is not set' })
export const failedWith = (error: SpeedError) => new SpeedFailed({ message: error.message, error })
const timedOut = (error = new SpeedError('timeout', 'Speed: no answer in time')) => new SpeedTimedOut({ message: error.message, error })

export type Guard = {
  timeoutMs: number
  breaker?: CircuitBreaker | undefined
  /** What a failed call says about Speed: `up` when it is our input that is wrong, `unknown` when we stopped the call. */
  verdict: (error: SpeedError) => 'up' | 'down' | 'unknown'
}

/** The deadline as `setTimeout` takes it, which JavaScript callers may count on: a number in a string is one, and nothing waits for ever. */
const milliseconds = (value: number): number => {
  const ms = Number(value)
  return ms >= 1 && ms < 2 ** 31 ? ms : 1
}

/** One call under a deadline. The signal aborts when the time is up or the Effect is stopped; nobody waits for the call to notice. */
const attempt = <A>(send: (signal: AbortSignal) => Promise<A>, timeoutMs: number): Effect.Effect<A, SpeedTimedOut | SpeedFailed> =>
  Effect.tryPromise({
    // Written out: Effect makes a signal only for a function that names one
    try: (signal) => send(signal),
    catch: (error) => {
      const known = error instanceof SpeedError ? error : new SpeedError('failed', 'Speed: the call failed', { cause: error })
      return known.code === 'timeout' ? timedOut(known) : failedWith(known)
    },
  }).pipe(Effect.timeoutOrElse({ duration: milliseconds(timeoutMs), orElse: () => Effect.fail(timedOut()) }))

/** One call, if the breaker lets it, and the breaker told how it went whatever happens. */
export const guarded = <A>(
  send: (signal: AbortSignal) => Promise<A>,
  { timeoutMs, breaker, verdict }: Guard,
): Effect.Effect<A, SpeedSkipped | SpeedTimedOut | SpeedFailed> =>
  breaker
    ? Effect.acquireUseRelease(
        Effect.suspend(() =>
          breaker.allow()
            ? Effect.succeed({ trial: breaker.state === 'half-open' })
            : Effect.fail(new SpeedSkipped({ message: 'Speed: skipped, it failed too often lately' })),
        ),
        () => attempt(send, timeoutMs),
        ({ trial }, exit) => Effect.sync(() => tell(breaker, exit, verdict, trial)),
      )
    : attempt(send, timeoutMs)

function tell(
  breaker: CircuitBreaker,
  exit: Exit.Exit<unknown, SpeedTimedOut | SpeedFailed>,
  verdict: Guard['verdict'],
  trial: boolean,
): void {
  // Only the trial call may leave its place to another. One that outlasts the pause can still free a later trial: one call more, accepted.
  const cancel = () => (trial ? breaker.cancel() : undefined)
  if (Exit.isSuccess(exit)) return breaker.success()
  // Stopped by the caller: it says nothing about Speed's health
  if (Cause.hasInterruptsOnly(exit.cause)) return cancel()
  const problem = Cause.findErrorOption(exit.cause)
  if (problem._tag === 'Some' && problem.value._tag === 'SpeedFailed') {
    const speed = verdict(problem.value.error)
    if (speed === 'unknown') return cancel()
    if (speed === 'up') return breaker.success()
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
      return { reason: 'timeout', error: problem.error }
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
  if (Cause.hasInterruptsOnly(exit.cause))
    return { ok: false, problem: failedWith(new SpeedError('canceled', 'Speed: canceled', { cause: signal?.reason })) }
  const problem = Cause.findErrorOption(exit.cause)
  if (problem._tag === 'Some') return { ok: false, problem: problem.value }
  return { ok: false, problem: failedWith(new SpeedError('failed', 'Speed: the call failed', { cause: Cause.squash(exit.cause) })) }
}

/** Tells an app's counter. One that throws must not break the page. */
export function count(to: { onFallback?: OnFallback | undefined }, problem: SpeedProblem): void {
  const { reason, error } = reasonOf(problem)
  try {
    to.onFallback?.(reason, error)
  } catch {
    // Not the caller's business
  }
}
