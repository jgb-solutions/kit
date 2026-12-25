/** What every account action answers: kit/auth/server's AuthResult has this shape. */
export type AccountResult = { ok: true } | { ok: false; code: string; retryAfter?: number | undefined }

/** Runs an action, turning a throw into `{ ok: false, code: 'fallback' }`: a screen never shows a raw error. */
export async function attempt<T extends AccountResult>(
  action: () => Promise<T>,
): Promise<T | { ok: false; code: string; retryAfter?: undefined }> {
  try {
    return await action()
  } catch {
    return { ok: false, code: 'fallback' }
  }
}
