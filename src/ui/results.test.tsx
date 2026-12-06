import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { Highlight, matchRanges, ResultGroup, ResultItem, ResultLink, ResultList, Results, TopResult } from './index'

const html = renderToStaticMarkup
const css = readFileSync('src/ui/results/styles/10-results.css', 'utf8')

describe('matchRanges', () => {
  test('finds each searched word, whatever its case', () => {
    expect(matchRanges('Moon landing sites on the Moon', 'moon')).toEqual([
      [0, 4],
      [26, 30],
    ])
    expect(matchRanges('Top 10 Longest Rivers', 'RIVERS top')).toEqual([
      [0, 3],
      [15, 21],
    ])
  })
  test('ignores accents both ways', () => {
    expect(matchRanges('Café de Flore', 'cafe')).toEqual([[0, 4]])
    expect(matchRanges('Kreyol ayisyen', 'kreyòl')).toEqual([[0, 6]])
  })
  test('merges matches that touch or overlap, and skips one-letter words', () => {
    expect(matchRanges('sunshine', 'sun suns shine')).toEqual([[0, 8]])
    expect(matchRanges('a day at a time', 'a')).toEqual([])
  })
  test('nothing searched, or nothing found, marks nothing', () => {
    expect(matchRanges('Jazz', '')).toEqual([])
    expect(matchRanges('Jazz', 'rock')).toEqual([])
  })
})

describe('Highlight', () => {
  test('marks the searched words and leaves the rest as it was', () => {
    expect(html(<Highlight text="Top 10 Moons of Saturn" query="moon" />)).toBe('Top 10 <mark data-slot="highlight">Moon</mark>s of Saturn')
  })
  test('text and query are never read as HTML', () => {
    const markup = html(<Highlight text={'<img src=x onerror=alert(1)> moon'} query={'moon <script>'} />)
    expect(markup).toBe('&lt;img src=x onerror=alert(1)&gt; <mark data-slot="highlight">moon</mark>')
  })
  test('with no match it is the text alone', () => {
    expect(html(<Highlight text="Jazz" query="rock" />)).toBe('Jazz')
  })
  test('the mark differs by more than colour', () => {
    expect(css).toMatch(/\[data-slot='highlight'\]\) \{[^}]*font-weight: 600/)
  })
})

describe('a results page', () => {
  const markup = html(
    <Results>
      <TopResult
        label="Top result"
        kind="Radio station"
        title={<ResultLink href="/radio/1">Smooth Jazz Lounge</ResultLink>}
        description="Live jazz, around the clock"
        actions={<button type="button">Listen</button>}
      />
      <ResultGroup title="Stations" count="2 matches" more={<a href="/radio?q=jazz">See all</a>}>
        <ResultList>
          <ResultItem
            title={<ResultLink href="/radio/2">Rio Jazz</ResultLink>}
            subtitle="Brazil"
            match={<Highlight text="jazz · bossa" query="jazz" />}
          />
          <ResultItem title={<ResultLink href="/radio/3">Night Jazz</ResultLink>} actions={<button type="button">Save</button>} />
        </ResultList>
      </ResultGroup>
    </Results>,
  )

  test('the answer comes first: the top result is before every group', () => {
    expect(markup).toStartWith('<div data-slot="results"><article data-slot="top-result">')
    expect(markup.indexOf('data-slot="top-result"')).toBeLessThan(markup.indexOf('data-slot="result-group"'))
  })
  test('headings in order: the top result and each group are h2, each result an h3', () => {
    expect(markup).toContain('<h2 data-slot="top-result-title"><a href="/radio/1" data-slot="result-link">Smooth Jazz Lounge</a></h2>')
    expect(markup).toContain('<h2 data-slot="result-group-title">Stations</h2>')
    expect(markup.match(/<h3 data-slot="result-item-title">/g)).toHaveLength(2)
  })
  test('a group shows its count and its "See all", and holds a real list', () => {
    expect(markup).toContain('<p data-slot="result-group-count">2 matches</p>')
    expect(markup).toContain('<div data-slot="result-group-more"><a href="/radio?q=jazz">See all</a></div>')
    expect(markup).toContain('<ul data-slot="result-list" data-layout="rows">')
  })
  test('a result is one link; why it matched is shown; its buttons are separate', () => {
    expect(markup).toContain('<p data-slot="result-item-match"><mark data-slot="highlight">jazz</mark> · bossa</p>')
    expect(markup).toContain('<div data-slot="result-item-actions"><button type="button">Save</button></div>')
    expect(markup.match(/data-slot="result-link"/g)).toHaveLength(3)
  })
  test('parts that have nothing to show are left out, not left empty', () => {
    const bare = html(<ResultItem title="Plain" />)
    expect(bare).toBe(
      '<li data-slot="result-item"><div data-slot="result-item-text"><h3 data-slot="result-item-title">Plain</h3></div></li>',
    )
    expect(html(<ResultGroup title="Songs" />)).not.toContain('result-group-count')
  })
  test('the list uses the page’s width on a wide screen, and a link’s touch area is its whole block', () => {
    expect(css).toMatch(
      /@media \(width >= 48rem\) \{\s*:where\(\[data-slot='result-list'\]\[data-layout='rows'\]\) \{\s*grid-template-columns: repeat\(2/,
    )
    expect(css).toMatch(/\[data-slot='result-link'\]\)::after \{[^}]*inset: 0/)
  })
})
