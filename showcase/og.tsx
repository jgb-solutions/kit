import { LOOKS, type LookName } from '../playground/ui-themes'
import { Avatar, Badge, Button, Card, CardAction, CardDescription, CardHeader, CardTitle, Chip, Field, FieldLabel, Switch } from '../src/ui'
import { SITE } from './site'

/** The share image (1200×630): the site's name over the same components in three themes. Drawn by scripts/showcase-og.ts. */
const COLUMNS: [look: LookName, scheme: 'light' | 'dark'][] = [
  ['neutral', 'light'],
  ['nightcast', 'dark'],
  ['marigold', 'light'],
]

export function ShareImage() {
  return (
    <div className="og">
      <div className="og-words">
        <p className="og-name">{SITE.name}</p>
        <p className="og-line">One set of components, many faces</p>
      </div>
      <div className="og-columns">
        {COLUMNS.map(([look, scheme]) => (
          <div key={look} className="og-column demo-surface" data-kit-theme={look} data-theme={scheme}>
            <p className="og-theme">{LOOKS[look].label}</p>
            <div className="demo-row">
              <Button>Save</Button>
              <Button variant="outline">Cancel</Button>
            </div>
            <div className="demo-row">
              <Badge variant="success">Active</Badge>
              <Chip selected>All</Chip>
              <Chip>Music</Chip>
            </div>
            <Card>
              <CardHeader>
                <CardTitle>Morning Jazz</CardTitle>
                <CardDescription>Live now</CardDescription>
                <CardAction>
                  <Avatar name="Ada Lovelace" size="sm" />
                </CardAction>
              </CardHeader>
              <Field orientation="horizontal">
                <Switch name={`og-${look}`} defaultChecked />
                <FieldLabel>Autoplay</FieldLabel>
              </Field>
            </Card>
          </div>
        ))}
      </div>
    </div>
  )
}

export const SHARE_IMAGE_CSS = `
html, body { margin: 0; }
.og { box-sizing: border-box; display: flex; flex-direction: column; width: 1200px; height: 630px; background: var(--background); color: var(--foreground); font-family: var(--font-body); }
.og-words { padding: 44px 56px 28px; }
.og-name { margin: 0; font-family: var(--font-display); font-size: 64px; font-weight: 800; line-height: 1.05; letter-spacing: -0.03em; }
.og-line { margin: 12px 0 0; color: var(--muted-foreground); font-size: 30px; line-height: 1.2; }
.og-columns { flex: 1; display: grid; grid-template-columns: repeat(3, 1fr); }
.og-column { display: flex; flex-direction: column; gap: 16px; padding: 28px 32px; }
.og-theme { margin: 0; font-family: var(--font-display); font-size: 26px; font-weight: var(--heading-weight); }
`
