#!/usr/bin/env bun
/**
 * Writes src/i18n/names/data.gen.ts: country, month and weekday names for kit's four languages, as
 * fixed tables. English, French and Spanish come from CLDR (cldr-json at the tag below, the release
 * engines ship); Haitian Creole from src/i18n/names/ht.ts, since CLDR has no Creole locale.
 *
 * Why fixed tables: engines disagree. For `ht`, Bun and Safari print "M09", "Sun" and bare codes
 * ("US"), Chrome falls back to the visitor's own language, and Hermes has no Intl.DisplayNames at all.
 * A server and a browser that word a date or a country differently break hydration (React #418).
 *
 *   bun run generate:names
 *
 * To move to a newer CLDR: change CLDR, run it, read the diff, commit.
 */
import { HT_COUNTRIES, HT_MONTHS, HT_WEEKDAYS } from '../src/i18n/names/ht'

const CLDR = '49.0.0'
const BASE = `https://raw.githubusercontent.com/unicode-org/cldr-json/${CLDR}/cldr-json`
const FROM_CLDR = ['en', 'fr', 'es'] as const
const OUT = new URL('../src/i18n/names/data.gen.ts', import.meta.url)

/**
 * Two-letter CLDR regions that aren't countries in ISO 3166-1: groupings (EU, EZ, UN, QO "Outlying
 * Oceania", ZZ "Unknown Region"), codes reserved for other uses (AC, CP, CQ, DG, EA, IC, TA) and CLDR's
 * pseudo-locale regions (XA, XB). XK
 * (Kosovo) stays: it isn't ISO-assigned, but data sources and the EU use it.
 */
const NOT_COUNTRIES = new Set(['EU', 'EZ', 'UN', 'QO', 'ZZ', 'AC', 'CP', 'CQ', 'DG', 'EA', 'IC', 'TA', 'XA', 'XB'])

async function json(path: string): Promise<unknown> {
  const response = await fetch(`${BASE}/${path}`)
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
  return response.json()
}

type Territories = { main: Record<string, { localeDisplayNames: { territories: Record<string, string> } }> }
type Width = Record<string, string>
type Gregorian = {
  main: Record<
    string,
    {
      dates: {
        calendars: {
          gregorian: { months: { format: { wide: Width; abbreviated: Width } }; days: { format: { wide: Width; abbreviated: Width } } }
        }
      }
    }
  >
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
const MONTHS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'] as const
const pick = (table: Width, keys: readonly string[]) =>
  keys.map((key) => {
    const value = table[key]
    if (!value) throw new Error(`missing ${key}`)
    return value
  })

const countries: Record<string, Record<string, string>> = {}
const months: Record<string, { long: string[]; short: string[] }> = {}
const weekdays: Record<string, { long: string[]; short: string[] }> = {}

for (const locale of FROM_CLDR) {
  const territories = ((await json(`cldr-localenames-full/main/${locale}/territories.json`)) as Territories).main[locale]!
    .localeDisplayNames.territories
  countries[locale] = Object.fromEntries(
    Object.entries(territories).filter(([code]) => /^[A-Z]{2}$/.test(code) && !NOT_COUNTRIES.has(code)),
  )
  const gregorian = ((await json(`cldr-dates-full/main/${locale}/ca-gregorian.json`)) as Gregorian).main[locale]!.dates.calendars.gregorian
  months[locale] = { long: pick(gregorian.months.format.wide, MONTHS), short: pick(gregorian.months.format.abbreviated, MONTHS) }
  weekdays[locale] = { long: pick(gregorian.days.format.wide, DAYS), short: pick(gregorian.days.format.abbreviated, DAYS) }
}

const codes = Object.keys(countries.en!).sort()
for (const locale of FROM_CLDR) {
  const missing = codes.filter((code) => !countries[locale]![code])
  if (missing.length) throw new Error(`${locale} has no name for ${missing.join(', ')}`)
}
const unknown = Object.keys(HT_COUNTRIES).filter((code) => !codes.includes(code))
if (unknown.length) throw new Error(`ht.ts names codes that aren't countries: ${unknown.join(', ')}`)
countries.ht = Object.fromEntries(codes.map((code) => [code, HT_COUNTRIES[code] ?? countries.en![code]!]))
months.ht = { long: [...HT_MONTHS.long], short: [...HT_MONTHS.short] }
weekdays.ht = { long: [...HT_WEEKDAYS.long], short: [...HT_WEEKDAYS.short] }

// Alphabetical order per language, worked out here so pickers don't depend on the engine's collation.
const order = Object.fromEntries(
  Object.entries(countries).map(([locale, names]) => {
    const collator = new Intl.Collator(locale === 'ht' ? 'fr' : locale, { sensitivity: 'base' })
    return [locale, [...codes].sort((a, b) => collator.compare(names[a]!, names[b]!))]
  }),
)

const lines = [
  '// Written by scripts/generate-names.ts from CLDR ' + CLDR + ' (en, fr, es) and src/i18n/names/ht.ts. Never edit by hand.',
  '',
  `export const CLDR_VERSION = '${CLDR}'`,
  '',
  `export const COUNTRY_CODES = ${JSON.stringify(codes)} as const`,
  '',
  'export type CountryCode = (typeof COUNTRY_CODES)[number]',
  '',
  `export const COUNTRY_NAMES = ${JSON.stringify(countries)} as const satisfies Record<string, Record<CountryCode, string>>`,
  '',
  `export const COUNTRY_ORDER = ${JSON.stringify(order)} as const satisfies Record<string, readonly CountryCode[]>`,
  '',
  `export const MONTH_NAMES = ${JSON.stringify(months)} as const`,
  '',
  `export const WEEKDAY_NAMES = ${JSON.stringify(weekdays)} as const`,
  '',
]
await Bun.write(OUT, lines.join('\n'))
await Bun.$`bun fmt ${OUT.pathname}`.quiet()
console.log(`✓ ${codes.length} countries, months and weekdays in en, fr, es (CLDR ${CLDR}) and ht → src/i18n/names/data.gen.ts`)
