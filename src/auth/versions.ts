/**
 * The auth libraries this kit release is tested with. Every app pins exactly these, so the auth set
 * moves in all apps together (one PR series), never one app at a time. No imports: a CI script reads it.
 *
 *   import { AUTH_VERSIONS, authVersionProblems } from '@jgb-solutions/kit/auth/versions'
 *   const problems = authVersionProblems(dependenciesOfEveryPackageJson)
 */
export const AUTH_VERSIONS = {
  'better-auth': '1.7.29',
  '@better-auth/passkey': '1.7.29',
  jose: '6.2.19',
} as const

/**
 * What differs from AUTH_VERSIONS in one package file's dependencies: each auth library the file
 * lists must be pinned to exactly the kit's version (no ranges). Libraries it doesn't list are fine.
 */
export function authVersionProblems(dependencies: Readonly<Record<string, string>>): string[] {
  const problems: string[] = []
  for (const [name, wanted] of Object.entries(AUTH_VERSIONS)) {
    const found = dependencies[name]
    if (found !== undefined && found !== wanted) problems.push(`${name} is ${found}, the kit's auth set has ${wanted}`)
  }
  return problems
}
