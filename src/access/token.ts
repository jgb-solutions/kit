/** What both ways into the Access check share: its settings, its answers, and where the token is. No Effect here. */
import type { JWTVerifyGetKey } from 'jose'

export type AccessSettings = {
  /** The Zero Trust team domain: `<team>.cloudflareaccess.com`. */
  teamDomain: string
  /** The Access application's audience (AUD) tag. */
  aud: string
  /**
   * The keys that sign the tokens. Leave it out in production: Access's public keys for the team are
   * fetched from `https://<team>/cdn-cgi/access/certs` and cached. Tests pass `accessTestKeys(…)`.
   */
  keys?: JWTVerifyGetKey
  /** Allowed clock difference with Cloudflare, in seconds (30 by default). */
  clockToleranceSeconds?: number
}

export type AccessFailure =
  'not-configured' | 'no-token' | 'bad-signature' | 'wrong-issuer' | 'wrong-audience' | 'expired' | 'keys-unavailable' | 'invalid'

export type AccessResult =
  | {
      ok: true
      /** The signed-in person's email, when the token carries one (service tokens don't). */
      email: string | null
      /** The token's subject: the Access user ID, or the service token's client ID. */
      subject: string | null
    }
  | { ok: false; reason: AccessFailure }

/** The token Access sent: its header first, then its cookie (server functions only carry the cookie). */
export function accessToken(headers: Headers): string | null {
  const header = headers.get('cf-access-jwt-assertion')?.trim()
  if (header) return header
  for (const part of (headers.get('cookie') ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=')
    if (name === 'CF_Authorization') return rest.join('=') || null
  }
  return null
}
