import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { adsAfterContent, checkTouchTargets } from '../testing'
import {
  AdSlot,
  pickHouseAd,
  Poster,
  Rail,
  RailArrows,
  RailHeader,
  RailHeading,
  RailItem,
  RailMore,
  RailTitle,
  RailTrack,
  ShareButtons,
  shareEmailHref,
  shareLinks,
  uiTextEn,
  uiTextEs,
  uiTextFr,
  uiTextHt,
} from './index'

const html = renderToStaticMarkup
const page = { url: 'https://example.com/films/dune?ref=a&b=1', title: 'Dune: "Part Two" <2024>', image: 'https://example.com/dune.jpg' }

describe('Rail', () => {
  const markup = html(
    <Rail aria-label="New this week">
      <RailHeader>
        <RailHeading>
          <RailTitle>New this week</RailTitle>
        </RailHeading>
        <RailMore render={<a href="/new" />}>See all</RailMore>
        <RailArrows previous="Scroll new this week back" next="Scroll new this week on" />
      </RailHeader>
      <RailTrack>
        <RailItem>One</RailItem>
        <RailItem>Two</RailItem>
      </RailTrack>
    </Rail>,
  )

  test('is a section with a real list inside, so a screen reader hears "list, 2 items"', () => {
    expect(markup).toStartWith('<section aria-label="New this week" data-slot="rail" data-layout="stacked">')
    expect(markup).toContain('<ul data-slot="rail-track">')
    expect(markup.match(/<li data-slot="rail-item">/g)).toHaveLength(2)
  })

  test('before it is measured, the row counts as fitting: the arrows are hidden and disabled, and nothing fades', () => {
    expect(markup).toContain('data-slot="rail-arrows" data-idle=""')
    expect(markup.match(/<button[^>]*disabled=""/g)).toHaveLength(2)
    expect(markup).not.toContain('data-more')
    expect(markup).not.toContain('data-overflow')
  })

  test('each arrow is a named button', () => {
    expect(markup).toContain('data-side="previous" aria-label="Scroll new this week back"')
    expect(markup).toContain('data-side="next" aria-label="Scroll new this week on"')
  })

  test('"See all" keeps the link it was given', () => {
    expect(markup).toMatch(/<a href="\/new" data-slot="rail-more">See all<svg/)
  })

  test('an arrow outside a rail says so', () => {
    expect(() => html(<RailArrows previous="Back" next="On" />)).toThrow('<RailArrows> must be inside <Rail>')
  })
})

describe('ShareButtons', () => {
  test('the links come in the one order, and Pinterest only with a picture', () => {
    expect(shareLinks(page).map((link) => link.network)).toEqual(['whatsapp', 'facebook', 'x', 'telegram', 'pinterest', 'linkedin'])
    expect(shareLinks({ url: page.url, title: page.title }).map((link) => link.network)).toEqual([
      'whatsapp',
      'facebook',
      'x',
      'telegram',
      'linkedin',
    ])
  })

  test('every value is encoded into its link', () => {
    for (const { href } of shareLinks(page)) {
      expect(href).toStartWith('https://')
      expect(href).not.toMatch(/[<>" ]/)
      expect(href).toContain(encodeURIComponent(page.url))
    }
    expect(shareEmailHref(page)).toBe(
      `mailto:?subject=${encodeURIComponent(page.title)}&body=${encodeURIComponent(`${page.title}\n${page.url}`)}`,
    )
  })

  const markup = html(<ShareButtons {...page} sprite="/assets/share-icons.svg" text={uiTextEn} />)

  test('plain links that open in a new tab, each named, with no script', () => {
    expect(markup).toContain('aria-label="Share on WhatsApp"')
    expect(markup.match(/target="_blank" rel="noopener noreferrer"/g)).toHaveLength(6)
    expect(markup).not.toContain('<script')
    expect(markup).toContain('<use href="/assets/share-icons.svg#whatsapp">')
  })

  test("the email link sits between Cloudflare's off-switch comments, with every value escaped", () => {
    const item = /<li><!--email_off-->(.*?)<!--\/email_off--><\/li>/.exec(markup)?.[1]
    expect(item).toBeDefined()
    expect(item).toContain('href="mailto:?subject=')
    expect(item).toContain('aria-label="Share by email"')
    // Nothing from the page's title or address can close the attribute or open a tag.
    const hostile = html(
      <ShareButtons
        url={'https://example.com/"><img src=x onerror=alert(1)>'}
        title={'"><script>alert(1)</script>'}
        sprite={'/s.svg"><b>'}
        text={{ ...uiTextEn, shareByEmail: '"><i>' }}
      />,
    )
    const hostileItem = /<!--email_off-->(.*?)<!--\/email_off-->/.exec(hostile)![1]!
    expect(hostileItem.match(/<[a-z]+/g)).toEqual(['<a', '<svg', '<use'])
    expect(hostileItem).not.toContain('<script')
    expect(hostileItem).not.toContain('<img')
  })

  test('copy is a button; the share sheet button waits for the browser; the status line starts empty', () => {
    expect(markup).toContain('<button type="button" data-slot="share-button" data-network="copy" aria-label="Copy link"')
    // Not known on the server: its place is marked, out of reach until the page comes alive.
    expect(markup).toContain(
      '<li data-slot="share-sheet" data-pending="" aria-hidden="true"><button type="button" data-slot="share-button" data-network="more"',
    )
    expect(markup).toMatch(/data-network="more"[^>]*disabled=""/)
    // 6 networks, email, copy and the share sheet: the count the stylesheet wraps into even rows.
    expect(markup).toContain('data-slot="share" data-size="md" data-count="9"')
    expect(markup).toContain('<span data-slot="share-status" role="status" aria-live="polite"></span>')
  })

  test('the four languages name every button', () => {
    for (const text of [uiTextEn, uiTextFr, uiTextEs, uiTextHt]) {
      expect(text.shareOn).toContain('{network}')
      for (const key of ['shareByEmail', 'copyLink', 'linkCopied', 'shareMore'] as const) expect(text[key].length).toBeGreaterThan(3)
    }
  })

  test('the icons file has a symbol for every button', () => {
    const sprite = readFileSync('src/ui/share-icons.svg', 'utf8')
    for (const id of ['whatsapp', 'facebook', 'x', 'telegram', 'pinterest', 'linkedin', 'email', 'copy', 'more'])
      expect(sprite).toContain(`<symbol id="${id}"`)
    expect(sprite).not.toMatch(/<script|href=|url\(/)
  })
})

describe('Poster', () => {
  test('shows the initials under the picture, on a tone made from the name', () => {
    const markup = html(<Poster name="Smooth Jazz Lounge" src="/cover.jpg" ratio="wide" />)
    expect(markup).toContain('role="img" aria-label="Smooth Jazz Lounge"')
    expect(markup).toContain('data-ratio="wide"')
    expect(markup).toMatch(/data-tone="[1-5]"/)
    expect(markup).toContain('<span data-slot="poster-fallback" aria-hidden="true">SL</span>')
    expect(markup).toContain('<img data-slot="poster-image" src="/cover.jpg" alt="" loading="lazy"')
  })
  test('with no picture there is no image at all, and a decorative one is hidden from screen readers', () => {
    const markup = html(<Poster name="Rio Talk" decorative />)
    expect(markup).not.toContain('<img')
    expect(markup).toContain('aria-hidden="true"')
    expect(markup).not.toContain('role="img"')
  })
})

describe('AdSlot', () => {
  const house = {
    href: 'https://example.com/tools',
    name: 'Example Tools',
    tagline: 'Free tools that run in your browser',
    icon: '/tools.svg',
    cta: 'Try it',
  }

  test('ads off: nothing is rendered and nothing is reserved', () => {
    expect(html(<AdSlot enabled={false} label="Advertisement" house={house} />)).toBe('')
  })

  test('a labelled region with the house ad under the network element', () => {
    const markup = html(
      <AdSlot size="banner" label="Advertisement" house={house} houseLabel="Also from us">
        <ins className="adsbygoogle" />
      </AdSlot>,
    )
    expect(markup).toStartWith('<aside data-slot="ad-slot" data-size="banner" aria-label="Advertisement">')
    expect(markup).toContain('<a data-slot="ad-house" href="https://example.com/tools">')
    expect(markup).toContain('<span data-slot="ad-house-label">Also from us</span>')
    expect(markup).toContain('<span data-slot="ad-house-cta">Try it</span>')
    // The tall slots' corner mark is decoration: the icon again, or the initials.
    expect(markup).toContain('<span data-slot="ad-house-mark" aria-hidden="true"><img src="/tools.svg" alt=""')
    expect(html(<AdSlot label="Advertisement" house={{ ...house, icon: undefined }} />)).toContain(
      '<span data-slot="ad-house-mark" aria-hidden="true">ET</span>',
    )
    expect(markup).toContain('<div data-slot="ad-unit"><ins class="adsbygoogle"></ins></div>')
  })

  test('the stylesheet hides the house ad only once the network marks its element as filled', () => {
    const css = readFileSync('src/ui/patterns/styles/30-ad.css', 'utf8')
    expect(css).toContain(":where([data-slot='ad-frame']:has([data-ad-status='filled'])) :where([data-slot='ad-house'])")
    expect(css).toMatch(/min-height: var\(--ad-height\)/)
  })

  test('a page always gets the same house ad', () => {
    const ads = [house, { ...house, name: 'Two' }, { ...house, name: 'Three' }]
    expect(pickHouseAd(ads, '/films/dune')).toBe(pickHouseAd(ads, '/films/dune')!)
    expect(new Set(['/a', '/b', '/c', '/d', '/e', '/f', '/g'].map((seed) => pickHouseAd(ads, seed)!.name)).size).toBeGreaterThan(1)
    expect(pickHouseAd([], '/a')).toBeUndefined()
  })
})

describe('kit/testing', () => {
  test('each check is self-contained, so a test runner can send its source to the page', () => {
    for (const check of [checkTouchTargets, adsAfterContent]) {
      const source = check.toString()
      expect(source).not.toMatch(/\bimport\b|\brequire\(/)
      // Runs with nothing but its own body: every name it uses is a local or a browser global.
      expect(() => new Function(`return (${source})`)).not.toThrow()
    }
  })
})
