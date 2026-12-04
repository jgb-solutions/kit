import { describe, expect, test } from 'bun:test'
import { authRouteHandler, hasSession, makePrivate, PRIVATE_HEADERS, privatePaths, sessionCookieNames } from './cache'

describe('session cookies', () => {
  test('names follow the cookie prefix', () => {
    expect(sessionCookieNames()).toEqual(['better-auth.session_token', '__Secure-better-auth.session_token', '__session'])
    expect(sessionCookieNames('myapp', [])).toEqual(['myapp.session_token', '__Secure-myapp.session_token'])
  })

  test('hasSession matches exact names only', () => {
    expect(hasSession('theme=dark; better-auth.session_token=abc')).toBe(true)
    expect(hasSession('__Secure-better-auth.session_token=abc')).toBe(true)
    expect(hasSession('__session=x')).toBe(true)
    expect(hasSession('my-better-auth.session_token=abc; theme=dark')).toBe(false)
    expect(hasSession('better-auth.session_data=abc')).toBe(false)
    expect(hasSession(null)).toBe(false)
    expect(hasSession('myapp.session_token=1', sessionCookieNames('myapp'))).toBe(true)
    expect(hasSession('better-auth.session_token=1', sessionCookieNames('myapp'))).toBe(false)
  })
})

describe('privatePaths', () => {
  const isPrivate = privatePaths(['admin', '/account/', 'sign-in', 'sign-up'])

  test('each path and what is under it, in every language folder', () => {
    for (const path of ['/admin', '/admin/users', '/account', '/fr/account', '/es/sign-in', '/ht/admin/users?x', '/sign-up/'])
      expect(isPrivate(path), path).toBe(true)
  })

  test('not other pages, nor names that only start the same', () => {
    for (const path of ['/', '/accounts', '/administrator', '/fr', '/blog/account', '/fra/account', '/sign-in-help'])
      expect(isPrivate(path), path).toBe(false)
  })

  test('without the language folder when asked, and nothing for an empty list', () => {
    expect(privatePaths(['account'], { localePrefix: false })('/fr/account')).toBe(false)
    expect(privatePaths([])('/account')).toBe(false)
    expect(privatePaths(['a.b'])('/aXb')).toBe(false)
  })
})

describe('private responses', () => {
  test('makePrivate sets no-store and drops CDN caching headers, keeping the rest', async () => {
    const response = makePrivate(
      new Response('hi', {
        status: 302,
        headers: {
          'cache-control': 'public, max-age=60',
          'cloudflare-cdn-cache-control': 'max-age=60',
          'cdn-cache-control': 'x',
          location: '/a',
        },
      }),
    )
    expect(response.status).toBe(302)
    expect(response.headers.get('cache-control')).toBe(PRIVATE_HEADERS['cache-control'])
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBeNull()
    expect(response.headers.get('cdn-cache-control')).toBeNull()
    expect(response.headers.get('location')).toBe('/a')
    expect(await response.text()).toBe('hi')
  })

  test('authRouteHandler makes every auth answer private, with the public request when given', async () => {
    const seen: string[] = []
    const auth = {
      handler: async (request: Request) => {
        seen.push(request.url)
        return new Response('{}', { headers: { 'cache-control': 'max-age=300' } })
      },
    }
    const handle = authRouteHandler(async () => auth, {
      publicRequest: (request) => new Request(request.url.replace('http:', 'https:'), request),
    })
    const response = await handle(new Request('http://example.com/api/auth/get-session'))
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(seen).toEqual(['https://example.com/api/auth/get-session'])
    expect((await authRouteHandler(auth)(new Request('http://example.com/api/auth/ok'))).headers.get('cache-control')).toBe(
      'private, no-store',
    )
  })
})
