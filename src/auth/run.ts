import { type APIError } from 'better-auth/api'
import { Cause, Effect, Exit, Option } from 'effect'

/**
 * Runs an Effect for Better Auth, whose hooks and endpoints take promises: a refusal is thrown as the answer it stands for, and what
 * broke, such as the database, as it came.
 */
export const runFor =
  <E>(answerTo: (refused: E) => APIError) =>
  async <A>(effect: Effect.Effect<A, E>): Promise<A> => {
    const exit = await Effect.runPromiseExit(effect)
    if (Exit.isSuccess(exit)) return exit.value
    const refused = Cause.findErrorOption(exit.cause)
    throw Option.isSome(refused) ? answerTo(refused.value) : Cause.squash(exit.cause)
  }
