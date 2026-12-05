import { expect, test } from 'bun:test'
import pkg from '../../package.json'
import { AUTH_VERSIONS, authVersionProblems } from './versions'

test('AUTH_VERSIONS is exactly what the kit is built and tested with', () => {
  const pinned: Record<string, string> = { ...pkg.devDependencies, ...pkg.dependencies }
  for (const [name, version] of Object.entries(AUTH_VERSIONS)) expect(pinned[name], name).toBe(version)
})

test('authVersionProblems: exact pins only, for the auth libraries a file lists', () => {
  expect(authVersionProblems({ react: '19.3.1', 'better-auth': AUTH_VERSIONS['better-auth'] })).toEqual([])
  expect(authVersionProblems({ 'better-auth': '^1.7.29', jose: '6.2.18' })).toEqual([
    `better-auth is ^1.7.29, the kit's auth set has ${AUTH_VERSIONS['better-auth']}`,
    `jose is 6.2.18, the kit's auth set has ${AUTH_VERSIONS.jose}`,
  ])
})
