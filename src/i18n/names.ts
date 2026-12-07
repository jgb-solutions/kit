/**
 * kit/i18n/names: country, month and weekday names in kit's four languages, from fixed tables, so the
 * server, every browser and the Expo app write them the same way.
 *
 * Never `Intl.DisplayNames` or `Intl.DateTimeFormat` month and weekday names for these: engines
 * disagree. For Haitian Creole, Bun and Safari print "M09", "Sun" and bare codes ("US"), Chrome uses
 * the visitor's own language, and Hermes has no `Intl.DisplayNames` at all; a server and a browser that
 * word a name differently break hydration (React #418). English, French and Spanish come from CLDR,
 * Creole from a hand-kept list, still drafts awaiting a native speaker (English names for the countries
 * it doesn't list). Regenerate with
 * `bun run generate:names`.
 *
 * A separate entry from kit/i18n, so pages that don't show these names don't carry the tables (about
 * 6 kB gzipped, held by `check:size`).
 */
import type { Locale } from '../i18n'
import { COUNTRY_CODES, COUNTRY_NAMES, COUNTRY_ORDER, MONTH_NAMES, WEEKDAY_NAMES, type CountryCode } from './names/data.gen'

export { CLDR_VERSION, COUNTRY_CODES, type CountryCode } from './names/data.gen'

/** "long" for running text ("septembre"), "short" for dates and tight spaces ("sept."). */
export type NameWidth = 'long' | 'short'

const CODES: ReadonlySet<string> = new Set(COUNTRY_CODES)

/** True for an ISO 3166-1 alpha-2 code kit has names for (upper case; XK, Kosovo, included). */
export function isCountryCode(value: unknown): value is CountryCode {
  return typeof value === 'string' && CODES.has(value)
}

/**
 * A country's name from its ISO 3166-1 alpha-2 code, in the given language: `countryName('US', 'fr')`
 * is "États-Unis". Case doesn't matter. Null for an empty or unknown code, never the code itself:
 * fall back to the data's own name (`countryName(code, locale) ?? row.country`).
 */
export function countryName(code: string | null | undefined, locale: Locale): string | null {
  const upper = code?.trim().toUpperCase()
  return isCountryCode(upper) ? COUNTRY_NAMES[locale][upper] : null
}

/**
 * Every country with its name, in alphabetical order for that language (worked out when the tables
 * were generated, so pickers don't depend on the engine's collation).
 */
export function countriesByName(locale: Locale): { code: CountryCode; name: string }[] {
  const names = COUNTRY_NAMES[locale]
  return COUNTRY_ORDER[locale].map((code) => ({ code, name: names[code] }))
}

/** A month's name, January = 0 (as `Date.prototype.getUTCMonth()` counts). Throws on 12 or more. */
export function monthName(month: number, locale: Locale, width: NameWidth = 'long'): string {
  const name = MONTH_NAMES[locale][width][month]
  if (name === undefined) throw new RangeError(`month must be 0 to 11, not ${month}`)
  return name
}

/** A weekday's name, Sunday = 0 (as `Date.prototype.getUTCDay()` counts). Throws on 7 or more. */
export function weekdayName(day: number, locale: Locale, width: NameWidth = 'long'): string {
  const name = WEEKDAY_NAMES[locale][width][day]
  if (name === undefined) throw new RangeError(`day must be 0 to 6, not ${day}`)
  return name
}
