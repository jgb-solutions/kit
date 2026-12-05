import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { SOFT_FILL_PERCENT, SOFT_TEXT_PERCENT } from '../tokens/contract'
import {
  Alert,
  AlertTitle,
  Avatar,
  avatarTone,
  Badge,
  Button,
  Card,
  CardLink,
  CardTitle,
  Checkbox,
  Chip,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  initials,
  Input,
  NativeSelect,
  Separator,
  Spinner,
  Switch,
  uiTextEn,
  uiTextEs,
  uiTextFr,
  uiTextHt,
} from './index'

const html = renderToStaticMarkup
const attr = (markup: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(markup)?.[1]
/** The control's own tag, without the markup around it. */
const input = (markup: string) => /<input[^>]*>/.exec(markup)![0]

describe('Button', () => {
  test('is a real button, with its variant and size as data attributes and no classes of its own', () => {
    const markup = html(<Button>Save</Button>)
    expect(markup).toBe(
      '<button type="button" data-slot="button" data-variant="primary" data-size="md"><span data-slot="button-label">Save</span></button>',
    )
  })

  test('busy: disabled, announced, and the label keeps its place under the spinner', () => {
    const markup = html(<Button busy>Save</Button>)
    expect(markup).toContain('disabled=""')
    expect(markup).toContain('aria-busy="true"')
    expect(markup).toContain('data-busy=""')
    expect(markup).toContain(
      '<span data-slot="button-label">Save</span><span data-slot="spinner" data-inside="" aria-hidden="true"></span>',
    )
  })

  test('render draws a link that stays a link: no type, and aria-disabled instead of disabled', () => {
    const markup = html(
      <Button variant="outline" disabled className="w-full" render={<a href="/docs" className="docs" />}>
        Docs
      </Button>,
    )
    expect(markup.startsWith('<a href="/docs" class="docs w-full" aria-disabled="true" data-slot="button" data-variant="outline"')).toBe(
      true,
    )
    expect(markup).not.toContain('type=')
    expect(markup).not.toContain(' disabled')
  })

  test('a caller can never overwrite the slot', () => {
    const markup = html(<Button {...({ 'data-slot': 'other' } as object)}>Go</Button>)
    expect(attr(markup, 'data-slot')).toBe('button')
  })
})

describe('Field', () => {
  test('wires the label, the hint and the error to the control, on the server', () => {
    const markup = html(
      <Field invalid>
        <FieldLabel>Email</FieldLabel>
        <Input type="email" name="email" />
        <FieldDescription>Only to sign in.</FieldDescription>
        <FieldError>Enter an email address.</FieldError>
      </Field>,
    )
    const id = attr(markup, 'for')!
    expect(id).toBeTruthy()
    expect(input(markup)).toContain(` id="${id}"`)
    const described = /aria-describedby="([^"]+)"/.exec(markup)![1]!.split(' ')
    expect(described).toHaveLength(2)
    for (const part of described) expect(markup).toContain(` id="${part}"`)
    expect(markup).toContain('aria-invalid="true"')
    expect(markup).toContain('role="alert"')
    expect(markup).toContain('data-invalid=""')
  })

  test('points at nothing that is not there', () => {
    const plain = html(
      <Field>
        <FieldLabel>Name</FieldLabel>
        <Input />
      </Field>,
    )
    expect(plain).not.toContain('aria-describedby')
    expect(plain).not.toContain('aria-invalid')
    // An error that is written but not shown yet (the field is valid) is not announced as the description.
    const valid = html(
      <Field>
        <FieldLabel>Name</FieldLabel>
        <Input />
        <FieldError>{''}</FieldError>
      </Field>,
    )
    expect(valid).not.toContain('role="alert"')
    expect(valid).not.toContain('aria-describedby')
  })

  test("a control's own props win, and a control outside a Field is left alone", () => {
    const own = html(
      <Field disabled>
        <FieldLabel htmlFor="mine">Name</FieldLabel>
        <Input id="mine" aria-describedby="hint" disabled={false} />
      </Field>,
    )
    expect(own).toContain('<label for="mine"')
    expect(own).toContain('id="mine"')
    expect(own).toContain('aria-describedby="hint"')
    expect(input(own)).not.toContain('disabled')
    expect(html(<Input name="q" />)).toBe('<input data-slot="input" name="q"/>')
  })

  test('checkbox, switch and native select keep their native types', () => {
    expect(html(<Checkbox name="a" />)).toBe('<input type="checkbox" data-slot="checkbox" name="a"/>')
    expect(html(<Switch name="b" />)).toBe('<input type="checkbox" role="switch" data-slot="switch" name="b"/>')
    const select = html(
      <NativeSelect name="c" className="w-40">
        <option>One</option>
      </NativeSelect>,
    )
    expect(select).toBe(
      '<span data-slot="native-select" class="w-40"><select name="c" data-slot="native-select-control"><option>One</option></select><span data-slot="native-select-icon" aria-hidden="true"></span></span>',
    )
  })
})

describe('display', () => {
  test('Avatar: initials under the picture, a steady tone from the name, a name for screen readers', () => {
    expect(initials('Ada Lovelace')).toBe('AL')
    expect(initials('  maya  ')).toBe('M')
    expect(initials('Jean-Luc de la Tour')).toBe('JT')
    expect(initials('émile zola')).toBe('ÉZ')
    expect(initials('')).toBe('')
    expect(avatarTone('Ada Lovelace')).toBe(avatarTone('Ada Lovelace'))
    for (const name of ['a', 'Ada', 'Maya Chen', '李雷']) expect([1, 2, 3, 4, 5]).toContain(avatarTone(name))
    const markup = html(<Avatar name="Ada Lovelace" src="/ada.jpg" />)
    expect(markup).toContain('role="img" aria-label="Ada Lovelace"')
    expect(markup).toContain('<span data-slot="avatar-fallback" aria-hidden="true">AL</span>')
    expect(markup).toContain('<img data-slot="avatar-image" src="/ada.jpg" alt="" loading="lazy" decoding="async"/>')
    expect(html(<Avatar name="Ada" decorative />)).toContain('aria-hidden="true"')
    expect(html(<Avatar name="Ada" src={null} />)).not.toContain('<img')
  })

  test('Chip: a toggle button, or a link that says it is the current one', () => {
    expect(html(<Chip selected>Jazz</Chip>)).toBe(
      '<button type="button" aria-pressed="true" data-slot="chip" data-selected="">Jazz</button>',
    )
    expect(html(<Chip>Rock</Chip>)).toContain('aria-pressed="false"')
    expect(html(<Chip selected render={<a href="/jazz" />} />)).toBe(
      '<a href="/jazz" aria-current="true" data-slot="chip" data-selected=""></a>',
    )
  })

  test('Card title level, card link, badge, separator, alert and spinner say what they are', () => {
    expect(html(<CardTitle render={<h2 />}>Plan</CardTitle>)).toBe('<h2 data-slot="card-title">Plan</h2>')
    expect(
      html(
        <Card interactive>
          <CardLink href="/x">Open</CardLink>
        </Card>,
      ),
    ).toBe('<div data-slot="card" data-interactive=""><a href="/x" data-slot="card-link">Open</a></div>')
    expect(html(<Badge variant="success">Active</Badge>)).toBe('<span data-slot="badge" data-variant="success">Active</span>')
    expect(html(<Separator />)).toContain('role="none"')
    expect(html(<Separator decorative={false} orientation="vertical" />)).toContain('role="separator" aria-orientation="vertical"')
    expect(html(<Alert tone="destructive" />)).toContain('role="alert"')
    expect(html(<Alert tone="info" />)).toContain('role="status"')
    expect(html(<AlertTitle>Saved</AlertTitle>)).toBe('<p data-slot="alert-title">Saved</p>')
    expect(html(<Spinner label={uiTextFr.loading} />)).toBe('<span role="status" aria-label="Chargement" data-slot="spinner"></span>')
  })
})

describe('words', () => {
  test('all four languages have every word', () => {
    const keys = Object.keys(uiTextEn).sort()
    for (const text of [uiTextFr, uiTextEs, uiTextHt]) {
      expect(Object.keys(text).sort()).toEqual(keys)
      for (const value of Object.values(text)) expect(value.trim().length).toBeGreaterThan(0)
    }
  })
})

describe('the stylesheet', () => {
  const dir = new URL('./styles/', import.meta.url)
  const css = readdirSync(dir)
    .filter((name) => name.endsWith('.css'))
    .sort()
    .map((name) => readFileSync(new URL(name, dir), 'utf8'))
    .join('\n')
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '')

  test('every rule targets a slot inside :where(), so it weighs nothing and never touches the app', () => {
    const selectors = [...bare.matchAll(/(?:^|[{};])\s*([^\s{};@][^{};]*)\{/g)].map((match) => match[1]!.trim())
    expect(selectors.length).toBeGreaterThan(80)
    const loose = selectors.filter(
      (selector) =>
        !/^(:where\(|from$|to$|\d+%$)/.test(selector) ||
        (selector.startsWith(':where(') && !selector.includes('data-slot') && !selector.includes("[dir='rtl']")),
    )
    expect(loose).toEqual([])
  })

  test('reads tokens only: no raw colours, and no images to allow in a content policy', () => {
    expect(bare.match(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|oklch\(/gi)).toBeNull()
    expect(bare).not.toContain('url(')
    expect(bare).not.toContain('!important')
  })

  test('status tints use the percentages the contrast check uses', () => {
    const tints = [...bare.matchAll(/color-mix\(in oklab, var\(--(?:badge|alert|avatar)-tone\) (\d+)%, var\(--card(-foreground)?\)\)/g)]
    expect(tints.length).toBeGreaterThanOrEqual(5)
    for (const [text, percent, foreground] of tints) {
      if (text.includes('--alert-tone) 30%')) continue
      expect(Number(percent)).toBe(foreground ? SOFT_TEXT_PERCENT : SOFT_FILL_PERCENT)
    }
  })

  test('every slot a component renders is styled or is a known bare one', () => {
    const rendered = new Set<string>()
    for (const file of ['button.tsx', 'display.tsx', 'feedback.tsx', 'field.tsx'])
      for (const [, slot] of readFileSync(new URL(file, new URL('./', import.meta.url)), 'utf8').matchAll(
        /data-slot(?:=|': )["']([\w-]+)["']/g,
      ))
        rendered.add(slot!)
    const unstyled = [...rendered].filter((slot) => !bare.includes(`[data-slot='${slot}']`))
    expect(unstyled.sort()).toEqual(['avatar-fallback', 'card-content'].filter((slot) => !bare.includes(`[data-slot='${slot}']`)))
  })
})
