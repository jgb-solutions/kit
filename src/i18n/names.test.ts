import { describe, expect, test } from 'bun:test'

import { LOCALES } from '../i18n'
import { COUNTRY_CODES, countriesByName, countryName, isCountryCode, monthName, weekdayName } from './names'

describe('countryName', () => {
  test('a name for every country in every language, never a bare code', () => {
    expect(COUNTRY_CODES.length).toBe(250)
    for (const locale of LOCALES) {
      for (const code of COUNTRY_CODES) {
        const name = countryName(code, locale)
        expect(name).toBeTruthy()
        expect(name).not.toBe(code)
        expect(name).not.toMatch(/^[A-Z]{2}$/)
      }
    }
  })

  test('CLDR names for English, French and Spanish', () => {
    expect(countryName('US', 'en')).toBe('United States')
    expect(countryName('US', 'fr')).toBe('États-Unis')
    expect(countryName('US', 'es')).toBe('Estados Unidos')
    expect(countryName('HT', 'fr')).toBe('Haïti')
    expect(countryName('XK', 'en')).toBe('Kosovo')
  })

  test("Creole: its own names, English for the countries it doesn't list (never French)", () => {
    expect(countryName('US', 'ht')).toBe('Etazini')
    expect(countryName('HT', 'ht')).toBe('Ayiti')
    expect(countryName('BR', 'ht')).toBe('Brezil')
    expect(countryName('NA', 'ht')).toBe('Namibia')
    expect(countryName('NA', 'fr')).toBe('Namibie')
  })

  test('any case and spaces; null for empty, unknown or non-country codes', () => {
    expect(countryName(' us ', 'en')).toBe('United States')
    for (const code of [null, undefined, '', 'ZZ', 'EU', 'UN', 'XA', 'USA', 'U', '001']) expect(countryName(code, 'en')).toBeNull()
    expect(isCountryCode('FR')).toBe(true)
    expect(isCountryCode('fr')).toBe(false)
  })

  test('the same output whatever the engine has: no Intl.DisplayNames at runtime', () => {
    // Hermes has no Intl.DisplayNames.
    const intl: { DisplayNames?: unknown } = Intl
    const real = intl.DisplayNames
    intl.DisplayNames = undefined
    try {
      expect(countryName('US', 'ht')).toBe('Etazini')
      expect(countryName('DE', 'fr')).toBe('Allemagne')
    } finally {
      intl.DisplayNames = real
    }
  })
})

describe('countriesByName', () => {
  test('every country once, sorted by its name in that language', () => {
    for (const locale of LOCALES) {
      const list = countriesByName(locale)
      expect(list.map((row) => row.code).sort()).toEqual([...COUNTRY_CODES])
      for (const row of list) expect(row.name).toBe(countryName(row.code, locale)!)
    }
    const fr = countriesByName('fr').map((row) => row.name)
    expect(fr.indexOf('Afrique du Sud')).toBeLessThan(fr.indexOf('Albanie'))
    expect(fr.indexOf('États-Unis')).toBeLessThan(fr.indexOf('Éthiopie'))
  })
})

describe('monthName and weekdayName', () => {
  test('twelve months and seven days in every language and width, all different', () => {
    for (const locale of LOCALES) {
      for (const width of ['long', 'short'] as const) {
        const months = Array.from({ length: 12 }, (_, month) => monthName(month, locale, width))
        const days = Array.from({ length: 7 }, (_, day) => weekdayName(day, locale, width))
        expect(new Set(months).size).toBe(12)
        expect(new Set(days).size).toBe(7)
        for (const name of [...months, ...days]) expect(name).not.toMatch(/^M\d\d$|^\d+$/)
      }
    }
  })

  test('CLDR forms for en, fr, es; the Creole table for ht', () => {
    expect(monthName(8, 'en')).toBe('September')
    expect(monthName(8, 'fr', 'short')).toBe('sept.')
    expect(monthName(8, 'es', 'short')).toBe('sept')
    expect(monthName(2, 'ht')).toBe('mas')
    expect(monthName(11, 'ht')).toBe('desanm')
    expect(monthName(11, 'ht', 'short')).toBe('des.')
    expect(weekdayName(0, 'en')).toBe('Sunday')
    expect(weekdayName(0, 'fr', 'short')).toBe('dim.')
    expect(weekdayName(1, 'ht')).toBe('lendi')
  })

  test('the indexes Date gives', () => {
    const date = new Date(Date.UTC(2026, 8, 6, 12))
    expect(monthName(date.getUTCMonth(), 'ht')).toBe('septanm')
    expect(weekdayName(date.getUTCDay(), 'es')).toBe('domingo')
  })

  test('out of range throws', () => {
    expect(() => monthName(12, 'en')).toThrow(RangeError)
    expect(() => weekdayName(-1, 'en')).toThrow(RangeError)
  })
})
