/** Settings checks every Speed client shares, whatever it speaks (gRPC-Web or HTTP+JSON). No dependency. */
import { SpeedError } from './errors'

export const DEFAULT_TIMEOUT_MS = 1500

/** The base address, checked: HTTPS, or plain HTTP on the machine itself; no user name, password, query or fragment. */
export function checkBaseUrl(raw: string): string {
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

/** A secret sent in a header: printable ASCII only, so no spaces or control characters (header injection). */
export function checkHeaderSecret(value: string, name: string): string {
  if (/[^\x21-\x7e]/.test(value)) throw new SpeedError('failed', `Speed: ${name} must be printable ASCII without spaces`)
  return value
}

export function checkTimeout(timeoutMs: number | undefined): number {
  const value = timeoutMs ?? DEFAULT_TIMEOUT_MS
  if (!(value > 0 && value <= 60_000)) throw new SpeedError('failed', 'Speed: timeoutMs must be between 1 and 60000')
  return value
}
