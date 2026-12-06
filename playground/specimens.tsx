import type { ReactNode } from 'react'
import { checkTheme, COLOR_TOKENS, cssVar, FONT_SIZES, scaleCss, themeCss } from '../src/tokens'
import {
  AdSlot,
  Alert,
  AlertActions,
  AlertDescription,
  AlertTitle,
  Avatar,
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardLink,
  CardTitle,
  Checkbox,
  Chip,
  ChipCount,
  Empty,
  EmptyActions,
  EmptyDescription,
  EmptyMedia,
  EmptyTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Highlight,
  Input,
  Kbd,
  NativeSelect,
  pickHouseAd,
  Poster,
  Radio,
  Rail,
  RailArrows,
  RailDescription,
  RailHeader,
  RailHeading,
  RailItem,
  RailMore,
  RailTitle,
  RailTrack,
  ResultGroup,
  ResultItem,
  ResultLink,
  ResultList,
  Results,
  Separator,
  ShareButtons,
  Skeleton,
  Spinner,
  Switch,
  Textarea,
  TopResult,
  uiTextEn,
  uiTextEs,
  uiTextFr,
  uiTextHt,
  type UiText,
} from '../src/ui'
import { LOOK_NAMES, lookOf, LOOKS, type LookName } from './ui-themes'

/**
 * kit/ui on kit/tokens: every component with sample content, as plain components. The playground's
 * `/ui` page (ui.tsx) and the public showcase (showcase/) both draw these. Nothing here touches
 * `window` or `document`, so they render on the server too.
 *
 * What is shown is set once per render pass with `configure()`: the theme, the scheme, the language
 * of the kit's own words, and "long text" (every label 40% longer, to find layouts that break in
 * translation).
 */
export type SpecimenSettings = {
  theme?: string | null
  scheme?: 'light' | 'dark' | null
  lang?: string | null
  long?: boolean
  /** The page's own query string: the playground's chips keep it and change one value. */
  query?: string
}
const TEXTS: Record<string, UiText> = { en: uiTextEn, fr: uiTextFr, es: uiTextEs, ht: uiTextHt }
let name: LookName = 'neutral'
let look = LOOKS[name]
let scheme: 'light' | 'dark' | null = null
let lang = 'en'
let text = TEXTS[lang]!
let long = false
let query = ''
/** Set what the specimens show. Call it before rendering them; what is left out keeps its value. */
export function configure(settings: SpecimenSettings) {
  if (settings.theme !== undefined) {
    name = lookOf(settings.theme)
    look = LOOKS[name]
  }
  if (settings.scheme !== undefined) scheme = settings.scheme
  if (settings.lang !== undefined) {
    lang = settings.lang && settings.lang in TEXTS ? settings.lang : 'en'
    text = TEXTS[lang]!
  }
  if (settings.long !== undefined) long = settings.long
  if (settings.query !== undefined) query = settings.query
  return { name, look, scheme, lang, long }
}
/** A label, stretched in "long text" mode the way a translation would stretch it. */
const t = (label: string) =>
  long ? `${label} ${'·'.repeat(Math.ceil(label.length * 0.2))}${label.slice(0, Math.ceil(label.length * 0.2))}` : label

// Lucide's icons (ISC licence). Decorative: the control names itself.
const Icon = ({ children }: { children: ReactNode }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
)
const PlusIcon = () => (
  <Icon>
    <path d="M5 12h14" />
    <path d="M12 5v14" />
  </Icon>
)
const TrashIcon = () => (
  <Icon>
    <path d="M3 6h18" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
  </Icon>
)
const InfoIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 16v-4" />
    <path d="M12 8h.01" />
  </Icon>
)
const HeartIcon = () => (
  <Icon>
    <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
  </Icon>
)
const SearchIcon = () => (
  <Icon>
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.3-4.3" />
  </Icon>
)

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = title.toLowerCase().replace(/[^a-z]+/g, '-')
  return (
    <section className="demo-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  )
}

const SWATCHES = COLOR_TOKENS.filter(
  (token) => !/Foreground$|^overlay$|^elevationColor$|^primaryText$|^sidebar|^chart|^popover$|^input$|^ring$|^border$/.test(token),
)

function Tokens() {
  return (
    <>
      <Section title="Colours">
        <div className="demo-swatches">
          {SWATCHES.map((token) => {
            const on = [
              'destructive',
              'destructiveSolid',
              'success',
              'warning',
              'info',
              'primary',
              'secondary',
              'accent',
              'muted',
              'card',
            ].includes(token)
              ? `var(${cssVar(token)}-foreground${token === 'muted' ? ', var(--foreground)' : ''})`
              : 'var(--foreground)'
            return (
              <div className="demo-swatch" key={token}>
                <span style={{ background: `var(${cssVar(token)})`, color: token === 'muted' ? 'var(--foreground)' : on }}>Aa</span>
                <code>{cssVar(token)}</code>
              </div>
            )
          })}
        </div>
      </Section>
      <Section title="Type">
        <div className="demo-type">
          <p
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: 'var(--font-size-3xl)',
              lineHeight: 'var(--line-height-3xl)',
              fontWeight: 'var(--heading-weight)',
            }}
          >
            The quick brown fox jumps over the lazy dog
          </p>
          {Object.keys(FONT_SIZES)
            .reverse()
            .slice(1)
            .map((size) => (
              <p key={size} style={{ fontSize: `var(--font-size-${size})`, lineHeight: `var(--line-height-${size})` }}>
                {size}: Tout voir · Ver todo · Wè tout · See all
              </p>
            ))}
        </div>
      </Section>
      <Section title="Radius and elevation">
        <div className="demo-shapes">
          {(['chip', 'control', 'card', 'sheet'] as const).map((radius, index) => (
            <div
              key={radius}
              className="demo-shape"
              style={{ borderRadius: `var(--radius-${radius})`, boxShadow: index ? `var(--elevation-${index})` : 'none' }}
            >
              {radius}
            </div>
          ))}
        </div>
      </Section>
    </>
  )
}

function Buttons() {
  return (
    <Section title="Buttons">
      <div className="demo-row">
        <Button>{t('Save changes')}</Button>
        <Button variant="secondary">{t('Secondary')}</Button>
        <Button variant="outline">{t('Outline')}</Button>
        <Button variant="ghost">{t('Ghost')}</Button>
        <Button variant="link" render={<a href="#buttons" />}>
          {t('A link')}
        </Button>
        <Button variant="destructive">
          <TrashIcon />
          {t('Delete')}
        </Button>
        <Button variant="destructive-solid">{t('Yes, delete')}</Button>
      </div>
      <div className="demo-row">
        <Button size="sm">{t('Small')}</Button>
        <Button>
          <PlusIcon />
          {t('Add item')}
        </Button>
        <Button size="lg">{t('Large')}</Button>
        <Button size="icon" variant="outline" aria-label="Save to favourites">
          <HeartIcon />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label={text.search}>
          <SearchIcon />
        </Button>
        <Button busy>{t('Saving')}</Button>
        <Button disabled>{t('Disabled')}</Button>
      </div>
    </Section>
  )
}

function Badges() {
  return (
    <Section title="Badges and chips">
      <div className="demo-row">
        <Badge>{t('New')}</Badge>
        <Badge variant="secondary">{t('Draft')}</Badge>
        <Badge variant="outline">{t('Archived')}</Badge>
        <Badge variant="success">{t('Active')}</Badge>
        <Badge variant="warning">{t('Needs review')}</Badge>
        <Badge variant="info">{t('Scheduled')}</Badge>
        <Badge variant="destructive">{t('Removed')}</Badge>
      </div>
      <div className="demo-row" role="group" aria-label="Filter by kind">
        <Chip selected>
          {t('All')} <ChipCount>128</ChipCount>
        </Chip>
        <Chip>
          {t('Music')} <ChipCount>64</ChipCount>
        </Chip>
        <Chip>
          {t('News')} <ChipCount>31</ChipCount>
        </Chip>
        <Chip render={<a href="#badges-and-chips" />}>{t('A link chip')}</Chip>
      </div>
    </Section>
  )
}

function Forms() {
  return (
    <Section title="Form">
      <div className="demo-two">
        <FieldGroup>
          <Field>
            <FieldLabel>{t('Display name')}</FieldLabel>
            <Input name="name" defaultValue="Ada Lovelace" autoComplete="name" />
            <FieldDescription>{t('Shown next to what you save.')}</FieldDescription>
          </Field>
          <Field invalid>
            <FieldLabel>{t('Email')}</FieldLabel>
            <Input name="email" type="email" defaultValue="ada@" autoComplete="email" />
            <FieldError>{t('Enter a full email address.')}</FieldError>
          </Field>
          <Field>
            <FieldLabel>{t('Country')}</FieldLabel>
            <NativeSelect name="country" defaultValue="ca">
              <option value="ca">Canada</option>
              <option value="ht">Haïti</option>
              <option value="fr">France</option>
              <option value="mx">México</option>
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel>{t('About')}</FieldLabel>
            <Textarea name="about" placeholder={t('A sentence or two')} />
          </Field>
          <Field disabled>
            <FieldLabel>{t('Username')}</FieldLabel>
            <Input name="username" defaultValue="ada" />
            <FieldDescription>{t('You can change it again in 30 days.')}</FieldDescription>
          </Field>
        </FieldGroup>
        <FieldGroup>
          <FieldSet>
            <FieldLegend>{t('Notify me about')}</FieldLegend>
            <Field orientation="horizontal">
              <Checkbox name="new" defaultChecked />
              <FieldLabel>{t('New episodes')}</FieldLabel>
            </Field>
            <Field orientation="horizontal">
              <Checkbox name="tips" />
              <FieldLabel>{t('Tips and picks')}</FieldLabel>
            </Field>
          </FieldSet>
          <FieldSet>
            <FieldLegend>{t('Quality')}</FieldLegend>
            <Field orientation="horizontal">
              <Radio name="quality" value="auto" defaultChecked />
              <FieldLabel>{t('Automatic')}</FieldLabel>
            </Field>
            <Field orientation="horizontal">
              <Radio name="quality" value="low" />
              <FieldLabel>{t('Data saver')}</FieldLabel>
            </Field>
          </FieldSet>
          <Field orientation="horizontal">
            <Switch name="autoplay" defaultChecked />
            <FieldLabel>{t('Autoplay the next one')}</FieldLabel>
            <FieldDescription>{t('Applies at once.')}</FieldDescription>
          </Field>
          <Field orientation="horizontal">
            <Switch name="mature" />
            <FieldLabel>{t('Show mature content')}</FieldLabel>
          </Field>
        </FieldGroup>
      </div>
    </Section>
  )
}

function Alerts() {
  return (
    <Section title="Alerts">
      <div className="demo-two">
        <Alert tone="info">
          <InfoIcon />
          <AlertTitle>{t('A new version is ready')}</AlertTitle>
          <AlertDescription>{t('Reload to get the latest fixes.')}</AlertDescription>
          <AlertActions>
            <Button size="sm" variant="outline">
              {t('Reload')}
            </Button>
          </AlertActions>
        </Alert>
        <Alert tone="success">
          <AlertTitle>{t('Saved')}</AlertTitle>
          <AlertDescription>{t('Your changes are live.')}</AlertDescription>
        </Alert>
        <Alert tone="warning">
          <AlertTitle>{t('Add a passkey')}</AlertTitle>
          <AlertDescription>{t('It is the only way back in if you forget your password.')}</AlertDescription>
        </Alert>
        <Alert tone="destructive" urgent={false}>
          <AlertTitle>{t('2 fields need your attention')}</AlertTitle>
          <AlertDescription>{t('Fix them, then save again.')}</AlertDescription>
        </Alert>
      </div>
    </Section>
  )
}

function Cards() {
  return (
    <Section title="Cards">
      <div className="demo-grid">
        <Card>
          <CardHeader>
            <CardTitle>{t('Morning Jazz')}</CardTitle>
            <CardDescription>{t('Live now · 12,400 listening')}</CardDescription>
            <CardAction>
              <Badge variant="success">{t('Live')}</Badge>
            </CardAction>
          </CardHeader>
          <CardContent>{t('Smooth standards and new voices, every morning until noon.')}</CardContent>
          <CardFooter>
            <Button size="sm">{t('Listen')}</Button>
            <Button size="sm" variant="ghost">
              <HeartIcon />
              {t('Save')}
            </Button>
          </CardFooter>
        </Card>
        <Card interactive>
          <div className="demo-media" />
          <CardHeader>
            <CardTitle>
              <CardLink href="#cards">{t('The whole card is one link')}</CardLink>
            </CardTitle>
            <CardDescription>{t('Hover it, or reach it with Tab: the card shows the ring.')}</CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('People')}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="demo-row">
              <Avatar name="Ada Lovelace" size="lg" />
              <Avatar name="Maya Chen" />
              <Avatar name="Émile Zola" />
              <Avatar name="Toussaint" size="sm" />
            </div>
            <Separator style={{ marginBlock: 'var(--space-4)' }} />
            <div className="demo-person">
              <Avatar name="Grace Hopper" decorative />
              <div>
                <strong>Grace Hopper</strong>
                <small>{t('Joined in March')}</small>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('Loading')}</CardTitle>
            <CardAction>
              <Spinner label={text.loading} />
            </CardAction>
          </CardHeader>
          <CardContent>
            <Skeleton style={{ height: '6rem' }} />
            <Skeleton style={{ marginBlockStart: 'var(--space-3)', width: '70%' }} />
            <Skeleton style={{ marginBlockStart: 'var(--space-2)', width: '45%' }} />
          </CardContent>
        </Card>
      </div>
    </Section>
  )
}

/** Where the page serves the share buttons' icons (the showcase copies the kit's file there). */
const SHARE_ICONS = '/share-icons.svg'

const SHOWS = [
  ['Morning Jazz', 'Live · jazz'],
  ['Night Drive', 'Synthwave'],
  ['The Long Read', 'Podcast · weekly'],
  ['Harbour News', 'Live · news'],
  ['Slow Sundays', 'Acoustic'],
  ['Deep Field', 'Science'],
  ['Corner Kick', 'Sport · live'],
  ['Paper Moon', 'Film · 1973'],
  ['Small Hours', 'Ambient'],
  ['Open Mic', 'Comedy'],
] as const
const GENRES = ['All', 'Jazz', 'News', 'Sport', 'Talk', 'Classical', 'Electronic', 'Kids', 'Culture', 'Comedy', 'Science', 'Film']
const HOUSE_ADS = [
  { href: '#pocket-tools', name: 'Pocket Tools', tagline: 'Free tools that run in your browser', cta: 'Try it' },
  { href: '#field-notes', name: 'Field Notes', tagline: 'Top ten lists about nearly everything', cta: 'Read' },
]

function Rows() {
  return (
    <Section title="Rows">
      <Rail className="demo-rail">
        <RailHeader>
          <RailHeading>
            <RailTitle render={<h3 />}>{t('New this week')}</RailTitle>
            <RailDescription>{t('Swipe, use the arrows, or Tab through the cards')}</RailDescription>
          </RailHeading>
          <RailMore render={<a href="#rows" />}>{text.seeAll}</RailMore>
          <RailArrows previous={`${text.previous}: ${t('New this week')}`} next={`${text.next}: ${t('New this week')}`} />
        </RailHeader>
        <RailTrack>
          {SHOWS.map(([title, hint]) => (
            <RailItem key={title}>
              <Card interactive className="demo-rail-card">
                <Poster name={title} ratio="wide" decorative />
                <CardHeader>
                  <CardTitle render={<h4 />}>
                    <CardLink href="#rows">{t(title)}</CardLink>
                  </CardTitle>
                  <CardDescription>{t(hint)}</CardDescription>
                </CardHeader>
              </Card>
            </RailItem>
          ))}
        </RailTrack>
      </Rail>
      <Rail layout="inline" className="demo-rail">
        <RailTrack aria-label={t('Genres')}>
          {GENRES.map((genre, index) => (
            <RailItem key={genre}>
              <Chip selected={index === 0} render={<a href="#rows" />}>
                {t(genre)}
              </Chip>
            </RailItem>
          ))}
        </RailTrack>
        <RailArrows previous={`${text.previous}: ${t('Genres')}`} next={`${text.next}: ${t('Genres')}`} />
      </Rail>
      <Rail className="demo-rail">
        <RailHeader>
          <RailHeading>
            <RailTitle render={<h3 />}>{t('A row that fits')}</RailTitle>
            <RailDescription>{t('No arrows when nothing is hidden; their space stays')}</RailDescription>
          </RailHeading>
          <RailArrows previous={`${text.previous}: ${t('A row that fits')}`} next={`${text.next}: ${t('A row that fits')}`} />
        </RailHeader>
        <RailTrack>
          {GENRES.slice(1, 3).map((genre) => (
            <RailItem key={genre}>
              <Chip render={<a href="#rows" />}>{t(genre)}</Chip>
            </RailItem>
          ))}
        </RailTrack>
      </Rail>
    </Section>
  )
}

function Posters() {
  return (
    <Section title="Posters">
      <div className="demo-posters">
        <Poster name="Paper Moon" ratio="portrait" />
        <Poster name="Morning Jazz" ratio="square" />
        <Poster name="Harbour News" ratio="wide" />
        <Poster name="Deep Field" ratio="square" />
        <Poster name="Night Drive" ratio="portrait" />
      </div>
    </Section>
  )
}

function Sharing() {
  const page = { url: 'https://example.com/shows/morning-jazz', title: 'Morning Jazz', image: 'https://example.com/morning-jazz.jpg' }
  return (
    <Section title="Share buttons">
      <div className="demo-row">
        <ShareButtons {...page} sprite={SHARE_ICONS} text={text} />
      </div>
      <div className="demo-row">
        <ShareButtons {...page} sprite={SHARE_ICONS} text={text} size="sm" />
      </div>
    </Section>
  )
}

function Ads() {
  return (
    <Section title="Ad slots">
      <div className="demo-ads">
        <AdSlot
          size="rectangle"
          label={t('Advertisement')}
          house={pickHouseAd(HOUSE_ADS, '/shows/morning-jazz')}
          houseLabel={t('Also from us')}
        />
        <AdSlot size="banner" label={t('Advertisement')} house={pickHouseAd(HOUSE_ADS, '/shows')} houseLabel={t('Also from us')} />
      </div>
    </Section>
  )
}

function SearchResults() {
  const query = 'moon'
  const lists = [
    ['Top 10 Largest Moons in the Solar System', 'Space', 'Ganymede, Titan, Callisto, Io, the Moon'],
    ['Top 10 Films Set in Space', 'Film', '#4 Moon (2009) · #7 Apollo 13'],
    ['Top 10 Most-Played Songs of 1969', 'Music', '#2 Bad Moon Rising'],
    ['Top 10 Night Hikes', 'Travel', 'Best under a full moon'],
  ] as const
  return (
    <Section title="Search results">
      <Results>
        <TopResult
          label={t('Top result')}
          media={<Poster name="Paper Moon" ratio="portrait" decorative />}
          kind={t('Film · 1973')}
          title={
            <ResultLink href="#results">
              <Highlight text="Paper Moon" query={query} />
            </ResultLink>
          }
          description={t('A con man and a nine-year-old cross Kansas selling Bibles.')}
          actions={
            <>
              <Button size="sm">{t('Where to watch')}</Button>
              <Button size="sm" variant="outline">
                {t('Save')}
              </Button>
            </>
          }
        />
        <ResultGroup title={t('Lists')} count={t('4 matches')} more={<a href="#results">{text.seeAll}</a>}>
          <ResultList>
            {lists.map(([title, kind, why]) => (
              <ResultItem
                key={title}
                media={<Poster name={kind} decorative />}
                title={
                  <ResultLink href="#results">
                    <Highlight text={t(title)} query={query} />
                  </ResultLink>
                }
                subtitle={t(kind)}
                match={<Highlight text={why} query={query} />}
              />
            ))}
          </ResultList>
        </ResultGroup>
        <ResultGroup title={t('Stations')} count={t('3 matches')}>
          <ResultList layout="grid">
            {['Moonlight Jazz', 'Half Moon Radio', 'Blue Moon FM'].map((name) => (
              <ResultItem
                key={name}
                media={<Poster name={name} ratio="wide" decorative />}
                title={
                  <ResultLink href="#results">
                    <Highlight text={name} query={query} />
                  </ResultLink>
                }
                subtitle={t('Live')}
              />
            ))}
          </ResultList>
        </ResultGroup>
      </Results>
    </Section>
  )
}

function EmptyState() {
  return (
    <Section title="Empty state">
      <Card>
        <Empty>
          <EmptyMedia>
            <svg
              viewBox="0 0 24 24"
              width="48"
              height="48"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
            </svg>
          </EmptyMedia>
          <EmptyTitle>{t('Nothing saved yet')}</EmptyTitle>
          <EmptyDescription>
            {t('Tap the heart on anything you like and it will wait for you here.')} <Kbd>S</Kbd>
          </EmptyDescription>
          <EmptyActions>
            <Button>{t('Browse what’s popular')}</Button>
          </EmptyActions>
        </Empty>
      </Card>
    </Section>
  )
}

function Words() {
  const keys = Object.keys(uiTextEn) as (keyof UiText)[]
  return (
    <Section title="Words">
      <div style={{ overflowX: 'auto' }} tabIndex={0} role="region" aria-label="The kit's words in four languages">
        <table className="demo-words">
          <thead>
            <tr>
              <th scope="col">English</th>
              <th scope="col">Français</th>
              <th scope="col">Español</th>
              <th scope="col">Kreyòl ayisyen</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => (
              <tr key={key}>
                <td>{uiTextEn[key]}</td>
                <td lang="fr">{uiTextFr[key]}</td>
                <td lang="es">{uiTextEs[key]}</td>
                <td lang="ht">{uiTextHt[key]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

function Report() {
  const report = checkTheme(look.theme)
  return (
    <Section title="Contrast check">
      <Alert tone={report.errors.length ? 'destructive' : 'success'} urgent={false} data-testid="contrast-report">
        <AlertTitle>
          {report.errors.length} errors, {report.warnings.length} warnings
        </AlertTitle>
        <AlertDescription>
          <ul className="demo-report">
            {[...report.errors, ...report.warnings].map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </AlertDescription>
      </Alert>
    </Section>
  )
}

const link = (changes: Record<string, string | null>) => {
  const next = new URLSearchParams(query)
  for (const [key, value] of Object.entries(changes)) value === null ? next.delete(key) : next.set(key, value)
  return `/ui?${next}`
}

function Gallery() {
  const both = Boolean(look.theme.light && look.theme.dark)
  return (
    <main className="demo-page">
      <header className="demo-top">
        <div>
          <h1>{look.label}</h1>
          <p>{look.note}</p>
        </div>
        <nav className="demo-nav" aria-label="Themes">
          {LOOK_NAMES.map((key) => (
            <Chip key={key} selected={key === name} render={<a href={link({ theme: key, scheme: null })} />}>
              {LOOKS[key].label}
            </Chip>
          ))}
          {both && (
            <Chip render={<a href={link({ scheme: scheme === 'dark' ? 'light' : 'dark' })} />}>{scheme === 'dark' ? 'Light' : 'Dark'}</Chip>
          )}
          <Chip selected={long} render={<a href={link({ long: long ? null : '1' })} />}>
            Long text
          </Chip>
        </nav>
      </header>
      <Buttons />
      <Badges />
      <Forms />
      <Alerts />
      <Cards />
      <EmptyState />
      <Tokens />
      <Words />
      <Report />
    </main>
  )
}

/** Every theme in its own column, each one scoped to its part of the page: one set of components, five faces. */
function Themes({ as: Tag = 'main' }: { as?: 'main' | 'div' }) {
  return (
    <Tag className="demo-themes">
      {LOOK_NAMES.map((key) => (
        <section
          key={key}
          className="demo-theme demo-surface"
          data-kit-theme={key}
          data-theme={scheme ?? undefined}
          data-density={key === 'admin' ? 'compact' : undefined}
          aria-label={LOOKS[key].label}
        >
          <h2>{LOOKS[key].label}</h2>
          <p>{LOOKS[key].note}</p>
          <div className="demo-row">
            <Button>{t('Save')}</Button>
            <Button variant="outline">{t('Cancel')}</Button>
            <Button variant="destructive">{t('Delete')}</Button>
          </div>
          <div className="demo-row">
            <Badge variant="success">{t('Active')}</Badge>
            <Badge variant="warning">{t('Draft')}</Badge>
            <Chip selected>{t('All')}</Chip>
            <Chip>{t('Music')}</Chip>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{t('Morning Jazz')}</CardTitle>
              <CardDescription>{t('Live now · 12,400 listening')}</CardDescription>
              <CardAction>
                <Avatar name="Ada Lovelace" size="sm" />
              </CardAction>
            </CardHeader>
            <Field>
              <FieldLabel>{t('Email')}</FieldLabel>
              <Input name={`email-${key}`} type="email" placeholder="you@example.com" autoComplete="email" />
            </Field>
            <Field orientation="horizontal">
              <Switch name={`switch-${key}`} defaultChecked />
              <FieldLabel>{t('Autoplay')}</FieldLabel>
            </Field>
            <Field orientation="horizontal">
              <Checkbox name={`check-${key}`} defaultChecked />
              <FieldLabel>{t('New episodes')}</FieldLabel>
            </Field>
          </Card>
          <Alert tone="info">
            <AlertTitle>{t('A new version is ready')}</AlertTitle>
          </Alert>
        </section>
      ))}
    </Tag>
  )
}

/**
 * The stylesheet a page of specimens needs besides core.css: the scales, the page's theme on the
 * root, and with `scoped`, every theme again under `[data-kit-theme="<name>"]` (the themes view, and
 * a page that switches theme by setting that attribute).
 */
export function specimenCss({ theme, scoped = false }: { theme?: LookName | null; scoped?: boolean }): string {
  return [
    scaleCss(),
    ...(theme ? [themeCss(LOOKS[theme].theme), LOOKS[theme].skin ?? ''] : []),
    ...(scoped
      ? LOOK_NAMES.flatMap((key) => [
          themeCss(LOOKS[key].theme, { scope: `[data-kit-theme="${key}"]` }),
          (LOOKS[key].skin ?? '').replaceAll('[data-slot=', `[data-kit-theme="${key}"] [data-slot=`).replace(':root, ', ''),
        ])
      : []),
  ].join('\n')
}

export {
  Ads,
  Alerts,
  Badges,
  Buttons,
  Cards,
  EmptyState,
  Forms,
  Gallery,
  Posters,
  Report,
  Rows,
  SearchResults,
  Sharing,
  Themes,
  Tokens,
  Words,
}
