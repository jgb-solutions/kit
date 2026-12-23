import { describe, expect, test } from 'bun:test'
import {
  ACCOUNT_NOT_LINKED,
  authErrorCode,
  isReservedUsername,
  usernameDraft,
  usernameLookalike,
  defineSignInReasons,
  displayNameProblem,
  isSafeRedirectPath,
  safeRedirect,
  usernameErrorCode,
  avatarInitials,
  GOOGLE_ALREADY_LINKED,
  GOOGLE_EMAIL_NOT_CONFIRMED,
  avatarSrc,
  defineRoles,
  isPlaceholderEmail,
  placeholderEmail,
  numberedUsernames,
  usernameFromName,
  usernameProblem,
} from './rules'

describe('usernames', () => {
  test('usernameProblem follows the username plugin rule', () => {
    expect(usernameProblem('maria')).toBeNull()
    expect(usernameProblem('ma')).toBe('too-short')
    expect(usernameProblem('a'.repeat(31))).toBe('too-long')
    expect(usernameProblem('Maria!')).toBe('characters')
  })

  test('usernameFromName joins the name, without accents', () => {
    expect(usernameFromName('Marie-Ève Côté')).toBe('marieevecote')
    expect(usernameFromName("Seán O'Brien Jr.")).toBe('seanobrienjr')
    expect(usernameFromName('Søren Łukasz Strauß')).toBe('sorenlukaszstrauss')
    expect(usernameFromName('İpek Işık')).toBe('ipekisik')
    expect(usernameFromName('李 Smith')).toBe('smith')
    expect(usernameFromName('A'.repeat(60))).toBe('a'.repeat(25))
  })

  test('usernameFromName gives nothing without a letter to use, or for an email address', () => {
    for (const name of [null, undefined, '', '  ', '李小龙', 'Иван', '🎉', '12345', 'jo.smith@example.com'])
      expect(usernameFromName(name)).toBe('')
  })

  test('numberedUsernames: the shortest numbers first, all valid', () => {
    expect(numberedUsernames('maria', () => 0)).toEqual([10, 10, 10, 100, 100, 100, 1000, 1000, 1000].map((n) => `maria${n}`))
    expect(numberedUsernames('maria', () => 0.9999).at(-1)).toBe('maria9999')
    for (const name of numberedUsernames('a'.repeat(25))) expect(usernameProblem(name)).toBeNull()
  })
})

describe('placeholder emails', () => {
  test('are recognised and never collide', () => {
    const a = placeholderEmail()
    expect(isPlaceholderEmail(a)).toBe(true)
    expect(isPlaceholderEmail(a.toUpperCase())).toBe(true)
    expect(a).not.toBe(placeholderEmail())
    expect(isPlaceholderEmail('ana@example.com')).toBe(false)
    expect(placeholderEmail(() => 'ab-cd')).toBe('abcd@users.invalid')
  })
})

describe('defineRoles', () => {
  const roles = defineRoles({ roles: ['user', 'editor', 'admin'], defaultRole: 'user', adminPanel: ['admin'] })

  test('roleOf: an admin-panel role wins, then the first known one, else the default', () => {
    expect(roles.roleOf('user,admin')).toBe('admin')
    expect(roles.roleOf('editor, user')).toBe('editor')
    expect(roles.roleOf('ghost')).toBe('user')
    expect(roles.roleOf(null)).toBe('user')
  })

  test('canOpenAdmin and isRole', () => {
    expect(roles.canOpenAdmin('user, admin')).toBe(true)
    expect(roles.canOpenAdmin('editor')).toBe(false)
    expect(roles.isRole('editor')).toBe(true)
    expect(roles.isRole('root')).toBe(false)
  })
})

describe('avatars', () => {
  test('avatarSrc: https only, Google pictures at the size shown', () => {
    expect(avatarSrc('https://lh3.googleusercontent.com/a/abc=s96-c', 36)).toBe('https://lh3.googleusercontent.com/a/abc=s72-c')
    expect(avatarSrc('https://example.com/me.png', 36)).toBe('https://example.com/me.png')
    expect(avatarSrc('http://example.com/me.png', 36)).toBe('')
    expect(avatarSrc('javascript:alert(1)', 36)).toBe('')
    expect(avatarSrc(null, 36)).toBe('')
  })

  test('avatarInitials', () => {
    expect(avatarInitials({ name: 'Maria Lopez', username: 'x' })).toBe('ML')
    expect(avatarInitials({ name: '', username: 'maria_lopez' })).toBe('ML')
    expect(avatarInitials({ name: 'Ana', username: 'ana' })).toBe('A')
  })
})

describe('authErrorCode', () => {
  test("Google's linking refusals, from an API body, a redirect or a code", () => {
    expect(authErrorCode({ code: 'OAUTH_LINK_ERROR', message: 'account not linked' })).toBe(ACCOUNT_NOT_LINKED)
    expect(authErrorCode('account_not_linked')).toBe(ACCOUNT_NOT_LINKED)
    expect(authErrorCode({ code: 'SOCIAL_ACCOUNT_ALREADY_LINKED' })).toBe(GOOGLE_ALREADY_LINKED)
    expect(authErrorCode('account_already_linked_to_different_user')).toBe(GOOGLE_ALREADY_LINKED)
    expect(authErrorCode({ code: 'LINKING_NOT_ALLOWED' })).toBe(GOOGLE_EMAIL_NOT_CONFIRMED)
  })

  test('anything else keeps its code', () => {
    expect(authErrorCode({ code: 'INVALID_USERNAME_OR_PASSWORD', message: 'x' })).toBe('INVALID_USERNAME_OR_PASSWORD')
    expect(authErrorCode({ code: 'OAUTH_LINK_ERROR', message: 'other' })).toBe('OAUTH_LINK_ERROR')
    expect(authErrorCode(null)).toBe('')
  })
})

describe('usernameErrorCode and displayNameProblem', () => {
  test('username problems become the codes Better Auth answers with', () => {
    expect(usernameErrorCode('ab')).toBe('USERNAME_TOO_SHORT')
    expect(usernameErrorCode('a'.repeat(31))).toBe('USERNAME_TOO_LONG')
    expect(usernameErrorCode('Ana!')).toBe('INVALID_USERNAME')
    expect(usernameErrorCode('ana.lopez')).toBeNull()
  })

  test('display names: trimmed, not empty, not too long, no control characters or angle brackets', () => {
    expect(displayNameProblem('  ')).toBe('empty')
    expect(displayNameProblem('a'.repeat(51))).toBe('too-long')
    expect(displayNameProblem('a'.repeat(20), 10)).toBe('too-long')
    expect(displayNameProblem('Ana\u0000')).toBe('characters')
    expect(displayNameProblem('<b>Ana</b>')).toBe('characters')
    expect(displayNameProblem(' Marie-Ève Dupont ')).toBeNull()
    expect(displayNameProblem('😀'.repeat(50))).toBeNull()
  })
})

describe('defineSignInReasons', () => {
  test('keeps only listed codes', () => {
    const { REASONS, reasonOf } = defineSignInReasons(['account', 'favorite'])
    expect(REASONS).toEqual(['account', 'favorite'])
    expect(reasonOf('favorite')).toBe('favorite')
    expect(reasonOf('<script>')).toBeUndefined()
    expect(reasonOf(undefined)).toBeUndefined()
  })
})

describe('safe redirects', () => {
  test('refuses every way of reaching another site', () => {
    for (const path of [
      '/\t/evil.example',
      '/\n/evil.example',
      '/\r/evil.example',
      '/\\evil.example',
      '/\\/evil.example',
      '/%09/evil.example',
      '/%0a/evil.example',
      '/%0D/evil.example',
      '/%5c/evil.example',
      '/%2f/evil.example',
      '/a\u007fb',
      '//evil.example',
      'https://evil.example',
      'evil.example',
      '/%E0%A4%A',
      `/${'a'.repeat(500)}`,
    ])
      expect(isSafeRedirectPath(path), JSON.stringify(path)).toBe(false)
  })

  test('keeps ordinary paths on this site', () => {
    for (const path of ['/', '/account', '/admin/users?q=a%20b', '/fr/compte#top', '/search?q=%C3%A9t%C3%A9'])
      expect(isSafeRedirectPath(path), path).toBe(true)
    expect(safeRedirect('/account')).toBe('/account')
    expect(safeRedirect('//evil.example')).toBeUndefined()
    expect(safeRedirect(42)).toBeUndefined()
  })
})

describe('username changes', () => {
  test('look-alike keys: case, dots, underscores and confusable characters', () => {
    expect(usernameLookalike('Adm1n')).toBe(usernameLookalike('admin'))
    expect(usernameLookalike('a.d_m.i.n')).toBe(usernameLookalike('admin'))
    expect(usernameLookalike('rnod')).toBe(usernameLookalike('mod'))
    expect(usernameLookalike('5upp0rt')).toBe(usernameLookalike('support'))
    expect(usernameLookalike('maria')).not.toBe(usernameLookalike('marta'))
  })

  test('reserved: the kit list, its look-alikes and the app list', () => {
    expect(isReservedUsername('admin')).toBe(true)
    expect(isReservedUsername('Supp0rt')).toBe(true)
    expect(isReservedUsername('cinetta')).toBe(false)
    expect(isReservedUsername('c1netta', ['cinetta'])).toBe(true)
    expect(isReservedUsername('maria.lopez')).toBe(false)
  })

  test('the draft check: same, invalid with the reason, or ask the server', () => {
    expect(usernameDraft(' ANA ', 'ana')).toEqual({ state: 'same' })
    expect(usernameDraft('ab', 'ana')).toEqual({ state: 'invalid', problem: 'too-short' })
    expect(usernameDraft('a'.repeat(31), 'ana')).toEqual({ state: 'invalid', problem: 'too-long' })
    expect(usernameDraft('ana k', 'ana')).toEqual({ state: 'invalid', problem: 'characters' })
    expect(usernameDraft('аna', 'ana')).toEqual({ state: 'invalid', problem: 'characters' })
    expect(usernameDraft('Ana.K', 'ana')).toEqual({ state: 'check', username: 'ana.k' })
  })
})
