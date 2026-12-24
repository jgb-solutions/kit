import { Data, Effect, Redacted } from 'effect'

/** A setting that is there but unsafe: an address without https, a key with spaces. The message never holds the key. */
export class SpeedMisconfigured extends Data.TaggedError('SpeedMisconfigured')<{ readonly message: string }> {}

export type SpeedSettings<A> = Effect.Effect<A, SpeedMisconfigured>

/** Makes a client whose settings are checked as it is made. */
export const checked = <A>(token: Redacted.Redacted<string> | undefined, make: (token: string | undefined) => A): SpeedSettings<A> =>
  Effect.try({
    try: () => make(token && Redacted.value(token)),
    catch: (error) => new SpeedMisconfigured({ message: error instanceof Error ? error.message : 'Speed: unsafe settings' }),
  })
