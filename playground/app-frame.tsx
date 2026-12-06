import { useState, type ReactNode } from 'react'
import {
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardLink,
  CardTitle,
  Chip,
  DialogBody,
  DialogClose,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Drawer,
  DrawerNav,
  DrawerSection,
  NavLink,
  Poster,
  Rail,
  RailArrows,
  RailHeader,
  RailHeading,
  RailItem,
  RailMore,
  RailTitle,
  RailTrack,
  SiteHeader,
  SiteHeaderActions,
  SiteHeaderBrand,
  SiteHeaderNav,
  SkipLink,
  TabBar,
  TabBarItem,
  TabBarSpacer,
} from '../src/ui'

/**
 * An invented content site built from kit/ui's frame: the header, the phone's bottom tab bar and the
 * menu drawer, around two rows. The showcase's "App frame" page shows it in a phone-size frame and
 * a wide one; the browser tests drive it directly. No app of ours is named or pictured here.
 */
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
// Lucide's icons (ISC licence).
const HomeIcon = () => (
  <Icon>
    <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
    <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Icon>
)
const LiveIcon = () => (
  <Icon>
    <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
    <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" />
    <circle cx="12" cy="12" r="2" />
    <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" />
    <path d="M19.1 4.9C23 8.8 23 15.1 19.1 19" />
  </Icon>
)
const SearchIcon = () => (
  <Icon>
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.3-4.3" />
  </Icon>
)
const HeartIcon = () => (
  <Icon>
    <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
  </Icon>
)
const MenuIcon = () => (
  <Icon>
    <path d="M4 12h16" />
    <path d="M4 18h16" />
    <path d="M4 6h16" />
  </Icon>
)

const SECTIONS = [
  ['Home', '#home', HomeIcon],
  ['Live', '#live', LiveIcon],
  ['Search', '#search', SearchIcon],
  ['Saved', '#saved', HeartIcon],
] as const
const SHOWS = [
  ['Morning Jazz', 'Live · jazz'],
  ['Night Drive', 'Synthwave'],
  ['The Long Read', 'Podcast · weekly'],
  ['Harbour News', 'Live · news'],
  ['Slow Sundays', 'Acoustic'],
  ['Deep Field', 'Science'],
  ['Corner Kick', 'Sport · live'],
] as const

function Row({ title }: { title: string }) {
  return (
    <Rail className="demo-rail">
      <RailHeader>
        <RailHeading>
          <RailTitle>{title}</RailTitle>
        </RailHeading>
        <RailMore render={<a href="#all" />}>See all</RailMore>
        <RailArrows previous={`Previous: ${title}`} next={`Next: ${title}`} />
      </RailHeader>
      <RailTrack>
        {SHOWS.map(([name, hint]) => (
          <RailItem key={name}>
            <Card interactive className="demo-rail-card">
              <Poster name={name} ratio="wide" decorative />
              <CardHeader>
                <CardTitle render={<h3 />}>
                  <CardLink href="#show">{name}</CardLink>
                </CardTitle>
                <CardDescription>{hint}</CardDescription>
              </CardHeader>
            </Card>
          </RailItem>
        ))}
      </RailTrack>
    </Rail>
  )
}

export function AppFrame({ brand }: { brand: string }) {
  const [menu, setMenu] = useState(false)
  const [menuButton, setMenuButton] = useState<HTMLButtonElement | null>(null)
  return (
    <div className="demo-app">
      <SkipLink href="#app-content">Skip to the content</SkipLink>
      <SiteHeader>
        <SiteHeaderBrand href="#home">{brand}</SiteHeaderBrand>
        <SiteHeaderNav aria-label="Sections">
          {SECTIONS.map(([label, href], index) => (
            <NavLink key={label} href={href} current={index === 0}>
              {label}
            </NavLink>
          ))}
        </SiteHeaderNav>
        <SiteHeaderActions>
          <Button ref={setMenuButton} variant="ghost" size="icon" aria-label="Menu" aria-haspopup="dialog" onClick={() => setMenu(true)}>
            <MenuIcon />
          </Button>
        </SiteHeaderActions>
      </SiteHeader>
      <Drawer side="end" open={menu} onOpenChange={setMenu} finalFocus={menuButton}>
        <DialogHeader>
          <DialogTitle>Menu</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <DrawerNav aria-label="More">
            <DrawerSection title="Account">
              <NavLink href="#sign-in">Sign in</NavLink>
              <NavLink href="#language">Language: English</NavLink>
            </DrawerSection>
            <DrawerSection title="More">
              <NavLink href="#podcasts">Podcasts</NavLink>
              <NavLink href="#about">About</NavLink>
              <NavLink href="#privacy">Privacy</NavLink>
            </DrawerSection>
          </DrawerNav>
        </DialogBody>
        <DialogFooter>
          <DialogClose>Close</DialogClose>
        </DialogFooter>
      </Drawer>
      <main id="app-content" tabIndex={-1} className="demo-app-main">
        <h1 className="demo-app-title">Good evening</h1>
        <div className="demo-app-chips">
          <Chip selected render={<a href="#all" />}>
            All
          </Chip>
          <Chip render={<a href="#music" />}>Music</Chip>
          <Chip render={<a href="#news" />}>News</Chip>
          <Chip render={<a href="#sport" />}>Sport</Chip>
        </div>
        <Row title="New this week" />
        <Row title="Live now" />
        <Row title="Because you saved Morning Jazz" />
      </main>
      <TabBar aria-label="Sections">
        {SECTIONS.map(([label, href, SectionIcon], index) => (
          <TabBarItem key={label} href={href} icon={<SectionIcon />} current={index === 0}>
            {label}
          </TabBarItem>
        ))}
      </TabBar>
      <TabBarSpacer />
    </div>
  )
}
