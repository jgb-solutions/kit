import { APIError } from 'better-auth/api'
import { Cause, Data, Effect, Exit, Option } from 'effect'

/** Why a request is refused: the code its answer has, and Better Auth's name for the status. */
export class Refused extends Data.TaggedError('Refused')<{
  readonly code: string
  readonly status: 'BAD_REQUEST' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'TOO_MANY_REQUESTS' | 'INTERNAL_SERVER_ERROR'
}> {}
export const answerTo = ({ code, status }: Refused) => APIError.from(status, { code, message: code })

/** Runs an Effect whose refusals are answers by now. What broke, such as the database, is thrown as it came. */
export async function settle<A>(effect: Effect.Effect<A>): Promise<A> {
  const exit = await Effect.runPromiseExit(effect)
  if (Exit.isSuccess(exit)) return exit.value
  throw Cause.squash(exit.cause)
}

/**
 * Runs an Effect for Better Auth, whose hooks and endpoints take promises: a refusal is thrown as the answer it stands for, and what
 * broke, such as the database, as it came.
 */
export const runFor =
  <E>(answer: (refused: E) => APIError) =>
  async <A>(effect: Effect.Effect<A, E>): Promise<A> => {
    const exit = await Effect.runPromiseExit(effect)
    if (Exit.isSuccess(exit)) return exit.value
    const refused = Cause.findErrorOption(exit.cause)
    throw Option.isSome(refused) ? answer(refused.value) : Cause.squash(exit.cause)
  }

export const run = runFor(answerTo)
