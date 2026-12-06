/**
 * Why a Speed call failed. `timeout`: no answer within the deadline. `canceled`: the caller's own
 * signal stopped it. `unauthenticated` / `forbidden`: the token is wrong or isn't allowed this.
 * `invalid_input`: Speed refused the input (too long, an emoji it has no artwork for). `rate_limited`,
 * `unavailable`: try again later. `bad_response`: Speed answered with something that isn't an image.
 * `not_configured`: the app has no SPEED_URL or SPEED_TOKEN. `failed`: anything else.
 */
export type SpeedErrorCode =
  | 'timeout'
  | 'canceled'
  | 'unauthenticated'
  | 'forbidden'
  | 'invalid_input'
  | 'rate_limited'
  | 'unavailable'
  | 'bad_response'
  | 'not_configured'
  | 'failed'

/**
 * A Speed call that failed. Its message never holds the token. Its `cause` is the underlying error
 * (Connect's, or the fetch's): log `code` and `message`, not `cause`, if a custom fetch adds request details.
 */
export class SpeedError extends Error {
  override readonly name = 'SpeedError'
  constructor(
    readonly code: SpeedErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options)
  }
}
