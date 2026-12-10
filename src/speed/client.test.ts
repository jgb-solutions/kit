import { describe, expect, test } from 'bun:test'
import { CircuitBreaker, createSpeedClient, SpeedError, type FallbackReason } from './client'

const URL_BASE = 'https://speed.example.com'
const TOKEN = 'test-token-not-a-secret'
const PUSH = { tokens: ['device-a'], title: 'Hi', body: 'There' }

/** A fake fetch that answers as Speed would, and records the requests it was sent. */
function fakeSpeed(answer: (request: Request) => Response | Promise<Response>) {
  const seen: Request[] = []
  const fetch = (async (input: RequestInfo | URL) => {
    const request = input as Request
    seen.push(request.clone())
    return answer(request)
  }) as typeof globalThis.fetch
  return { fetch, seen }
}

describe('createSpeedClient', () => {
  test('not configured: every call answers not-configured at once, without a request', async () => {
    const reasons: FallbackReason[] = []
    const { fetch, seen } = fakeSpeed(() => Response.json({ job_id: 'j1' }, { status: 202 }))
    const speed = createSpeedClient({ url: '', token: TOKEN, fetch, onFallback: (reason) => reasons.push(reason) })
    expect(speed.configured).toBe(false)
    expect(await speed.sendPush(PUSH)).toEqual({ ok: false, reason: 'not-configured' })
    expect(seen).toHaveLength(0)
    expect(reasons).toEqual(['not-configured'])
  })

  test('sendPush posts the push with the token and Access headers, and returns the job id', async () => {
    const { fetch, seen } = fakeSpeed(() => Response.json({ job_id: 'j1' }, { status: 202 }))
    const speed = createSpeedClient({
      url: `${URL_BASE}/`,
      token: TOKEN,
      access: { clientId: 'id.access', clientSecret: 'access-secret' },
      fetch,
    })
    expect(await speed.sendPush(PUSH)).toEqual({ ok: true, data: { job_id: 'j1' } })
    const [request] = seen
    expect(request?.method).toBe('POST')
    expect(request?.url).toBe(`${URL_BASE}/api/v1/pushes`)
    expect(request?.redirect).toBe('manual')
    expect(request?.headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
    expect(request?.headers.get('cf-access-client-id')).toBe('id.access')
    expect(request?.headers.get('cf-access-client-secret')).toBe('access-secret')
    expect(await request?.json()).toEqual(PUSH)
  })

  test('refused input is an invalid_input error that does not count against Speed', async () => {
    const breaker = new CircuitBreaker({ failures: 1 })
    const { fetch } = fakeSpeed(() =>
      Response.json({ message: 'The title is required.', errors: { title: ['required'] } }, { status: 422 }),
    )
    const speed = createSpeedClient({ url: URL_BASE, token: TOKEN, fetch, breaker })
    const result = await speed.sendPush({ ...PUSH, title: '' })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reason).toBe('error')
    expect(result.error?.code).toBe('invalid_input')
    expect(result.error?.message).toBe('Speed: 422 The title is required.')
    expect(breaker.state).toBe('closed')
  })

  test('a wrong token is unauthenticated, and the message never holds the token', async () => {
    const { fetch } = fakeSpeed(() => Response.json({ message: 'Unauthenticated.' }, { status: 401 }))
    const result = await createSpeedClient({ url: URL_BASE, token: TOKEN, fetch }).sendPush(PUSH)
    expect(!result.ok && result.error?.code).toBe('unauthenticated')
    expect(JSON.stringify(!result.ok && result.error?.message)).not.toContain(TOKEN)
  })

  test('server errors open the breaker, which then skips Speed', async () => {
    const { fetch, seen } = fakeSpeed(() => new Response('down', { status: 503 }))
    const speed = createSpeedClient({ url: URL_BASE, token: TOKEN, fetch })
    for (let i = 0; i < 3; i++) {
      const result = await speed.sendPush(PUSH)
      expect(!result.ok && result.error?.code).toBe('unavailable')
    }
    expect(await speed.sendPush(PUSH)).toEqual({ ok: false, reason: 'breaker-open' })
    expect(seen).toHaveLength(3)
  })

  test('never waits past the deadline, even when fetch ignores the signal', async () => {
    const { fetch } = fakeSpeed(() => new Promise<Response>(() => {}))
    const started = Date.now()
    const result = await createSpeedClient({ url: URL_BASE, token: TOKEN, fetch, timeoutMs: 50 }).sendPush(PUSH)
    expect(Date.now() - started).toBeLessThan(1000)
    expect(result).toMatchObject({ ok: false, reason: 'timeout' })
  })

  test('a redirect is refused, so the token is never sent on', async () => {
    const { fetch, seen } = fakeSpeed(() => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example.com/' } }))
    const result = await createSpeedClient({ url: URL_BASE, token: TOKEN, fetch }).sendPush(PUSH)
    expect(!result.ok && result.error?.code).toBe('unavailable')
    expect(seen).toHaveLength(1)
  })

  test("the caller's cancel stops the call without counting against Speed", async () => {
    const breaker = new CircuitBreaker({ failures: 1 })
    const { fetch } = fakeSpeed(
      (request) =>
        new Promise<Response>((_, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true })),
    )
    const controller = new AbortController()
    const pending = createSpeedClient({ url: URL_BASE, token: TOKEN, fetch, breaker }).sendPush(PUSH, { signal: controller.signal })
    controller.abort()
    const result = await pending
    expect(!result.ok && result.error?.code).toBe('canceled')
    expect(breaker.state).toBe('closed')
  })

  test('an answer without a job id is a bad response', async () => {
    const { fetch } = fakeSpeed(() => Response.json({ queued: true }, { status: 202 }))
    const result = await createSpeedClient({ url: URL_BASE, token: TOKEN, fetch }).sendPush(PUSH)
    expect(!result.ok && result.error?.code).toBe('bad_response')
  })

  test('a counter that throws does not break the call', async () => {
    const speed = createSpeedClient({
      onFallback: () => {
        throw new Error('counter down')
      },
    })
    expect(await speed.sendPush(PUSH)).toEqual({ ok: false, reason: 'not-configured' })
  })

  test('unsafe settings throw when the client is created', () => {
    expect(() => createSpeedClient({ url: 'http://speed.example.com', token: TOKEN })).toThrow(SpeedError)
    expect(() => createSpeedClient({ url: 'https://user:pw@speed.example.com', token: TOKEN })).toThrow(SpeedError)
    expect(() => createSpeedClient({ url: URL_BASE, token: 'bad token' })).toThrow(SpeedError)
    expect(() => createSpeedClient({ url: URL_BASE, token: TOKEN, access: { clientId: 'id', clientSecret: 'x\r\ny' } })).toThrow(SpeedError)
    expect(() => createSpeedClient({ url: 'http://localhost:8000', token: TOKEN }).configured).not.toThrow()
  })
})
