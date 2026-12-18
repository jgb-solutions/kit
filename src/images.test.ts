import { describe, expect, it } from 'bun:test'
import { isProxyableSource, isWsrvUrl, sizedImage, wsrvSrcSet, wsrvUrl } from './images'

const photo = 'https://image.tmdb.org/t/p/w500/abc.jpg?x=1&y=2'
const params = (url: string | null | undefined) => new URL(url ?? '').searchParams

describe('wsrvUrl', () => {
  it('encodes the source as one parameter and defaults to never-enlarged WebP at 75', () => {
    const url = wsrvUrl(photo, { width: 160 })
    expect(url?.startsWith('https://wsrv.nl/?url=https%3A%2F%2Fimage.tmdb.org')).toBe(true)
    const p = params(url)
    expect(p.get('url')).toBe(photo)
    expect([p.get('w'), p.get('q'), p.get('output'), p.get('default'), p.has('we')]).toEqual(['160', '75', 'webp', '1', true])
    expect(p.has('h')).toBe(false)
  })

  it('crops with a height (cover by default) and takes fit, format, quality and alignment', () => {
    const p = params(wsrvUrl(photo, { width: 100, height: 150, align: 'top', format: 'avif', quality: 60 }))
    expect([p.get('w'), p.get('h'), p.get('fit'), p.get('a'), p.get('output'), p.get('q')]).toEqual([
      '100',
      '150',
      'cover',
      'top',
      'avif',
      '60',
    ])
    expect(params(wsrvUrl(photo, { width: 100, height: 150, fit: 'contain' })).get('fit')).toBe('contain')
  })

  it('scales by dpr', () => {
    const p = params(wsrvUrl(photo, { width: 100, height: 150, dpr: 2 }))
    expect([p.get('w'), p.get('h')]).toEqual(['200', '300'])
  })

  it('handles the fallback', () => {
    expect(params(wsrvUrl(photo, { width: 10, fallback: 'none' })).has('default')).toBe(false)
    expect(wsrvUrl(photo, { width: 10, fallback: 'https://example.com/x.png' })).toContain('&default=https%3A%2F%2Fexample.com%2Fx.png')
    expect(() => wsrvUrl(photo, { width: 10, fallback: 'javascript:alert(1)' })).toThrow(RangeError)
  })

  it('refuses sources that are not plain http(s)', () => {
    for (const bad of [
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'file:///etc/passwd',
      '//example.com/a.jpg',
      '/a.jpg',
      'ftp://example.com/a.jpg',
      'https://user:pass@example.com/a.jpg',
      'https:// www.example.org/ favicon.ico',
      `https://example.com/${'a'.repeat(3000)}`,
      '',
    ])
      expect(wsrvUrl(bad, { width: 100 })).toBeNull()
    expect(wsrvUrl(null)).toBeNull()
    expect(wsrvUrl(undefined)).toBeNull()
    expect(wsrvUrl('http://example.com/a.jpg', { width: 100 })).toContain('url=http%3A%2F%2Fexample.com%2Fa.jpg')
  })

  it('does not wrap a wsrv.nl address twice', () => {
    const once = wsrvUrl(photo, { width: 100 }) ?? ''
    expect(wsrvUrl(once, { width: 200 })).toBe(once)
    expect(wsrvUrl('http://wsrv.nl/?url=x')).toBeNull()
    expect(isWsrvUrl('https://images.weserv.nl/?url=x')).toBe(true)
    expect(isWsrvUrl('https://wsrv.nl.evil.example/?url=x')).toBe(false)
    expect(isProxyableSource('https://wsrv.nl.evil.example/a.jpg')).toBe(true)
  })

  it('throws on sizes and quality out of range', () => {
    expect(() => wsrvUrl(photo, { width: 0 })).toThrow(RangeError)
    expect(() => wsrvUrl(photo, { width: 5000 })).toThrow(RangeError)
    expect(() => wsrvUrl(photo, { width: Number.NaN })).toThrow(RangeError)
    expect(() => wsrvUrl(photo, { width: 100, quality: 0 })).toThrow(RangeError)
  })
})

describe('wsrvSrcSet and sizedImage', () => {
  it('gives 1x and 2x files, the 2x as src', () => {
    const set = wsrvSrcSet(photo, { width: 160, height: 240 })
    const [one, two] = (set ?? '').split(', ')
    expect(one?.endsWith(' 1x')).toBe(true)
    expect(two?.endsWith(' 2x')).toBe(true)
    expect(params(one?.replace(/ 1x$/, '')).get('w')).toBe('160')
    const image = sizedImage(photo, { width: 160, height: 240 })
    expect(image?.srcset).toBe(set ?? undefined)
    expect(params(image?.src).get('w')).toBe('320')
  })

  it('returns an existing wsrv address as src alone, and null for unusable sources', () => {
    const existing = wsrvUrl(photo, { width: 100 }) ?? ''
    expect(sizedImage(existing, { width: 100 })).toEqual({ src: existing, srcset: undefined })
    expect(sizedImage('data:image/png;base64,AA', { width: 100 })).toBeNull()
    expect(sizedImage(null)).toBeNull()
  })
})
