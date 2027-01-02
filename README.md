# @jgb-solutions/kit

One package for JGB Solutions apps, in tree-shakable namespaces: the generic plumbing web apps need (Cloudflare Access, Better Auth) the admin panel kit (`kit/admin`), the shared sign-in and account pages (`kit/account`) and the design system (`kit/tokens`, `kit/ui`). An app bundles only the subpaths it imports: one using `kit/access` never ships admin or React code (`bun run check:install` proves it). ESM with TypeScript types, one subpath per module, MIT licensed. The modules run anywhere with Web Crypto and `fetch`: Bun, Node and Cloudflare Workers (`kit/auth/bun` on Bun only, `kit/auth/expo` in React Native, `kit/admin` and `kit/account` in React 19 apps, `kit/account/native` and `kit/shell/native` in Expo).

```bash
bun add @jgb-solutions/kit
```

## Modules

### `@jgb-solutions/kit/access`: Cloudflare Access, checked on the server

Cloudflare Access signs people in at the edge and passes a signed token (RS256) with each request it lets through: the `Cf-Access-Jwt-Assertion` header and the `CF_Authorization` cookie. An edge rule only covers the paths it matches, so client-side navigation, server functions and RPC calls can reach the server without passing through it. Check the token on the server for every protected call:

```ts
import { verifyAccess } from '@jgb-solutions/kit/access'

// The app's own Access application: its team domain and audience (AUD) tag.
const settings = { teamDomain: '<team>.cloudflareaccess.com', aud: '<the application AUD tag>' }

const result = await verifyAccess(request.headers, settings)
if (!result.ok) return new Response('Forbidden', { status: 403 }) // result.reason says why
result.email // the signed-in person (null for a service token)
```

- **Fails closed.** Missing settings, no token, a bad signature, the wrong issuer or audience, an expired token or keys that can't be fetched all return `{ ok: false, reason }`. It never throws.
- **RS256 only.** The issuer must be `https://<team>.cloudflareaccess.com`, and the token must carry `exp`, `iat`, `iss` and `aud`. The default clock tolerance is 30 seconds.
- **It needs `effect`,** exactly 4.2.2 (an optional peer dependency), since 0.9.0-beta.25: `bun add effect@4.2.2`. An app that writes no Effect sees nothing of it.
- **Keys:** Access's public keys for the team, fetched from its `cdn-cgi/access/certs` endpoint and cached (5-second timeout).
- **Tests sign their own tokens.** A test server makes a throwaway key pair and passes the public key set in `ACCESS_TEST_JWKS`. `accessTestKeys(env, { enabled })` returns those keys only when the caller says it is a test server:

  ```ts
  const keys = accessTestKeys(process.env, { enabled: process.env.E2E === '1' && !isProductionBuild })
  const result = await verifyAccess(headers, { ...settings, ...(keys ? { keys } : {}) })
  ```

- **The production guard.** Anyone holding a test key could sign in where test keys are accepted. Where the production build starts, refuse to run with any test-only setting:

  ```ts
  const problems = accessTestProblems(process.env, { production: isProductionBuild, alsoForbidden: ['E2E'] })
  if (problems.length) throw new Error(problems.join('\n'))
  ```

Keep the app's own role check after this one: Access decides who may reach the app, and the app decides what they may do.

#### `@jgb-solutions/kit/access/effect`: the same check, for a server written with Effect

```ts
import { checkAccess } from '@jgb-solutions/kit/access/effect'

const person = checkAccess(request.headers, settings) // { email, subject }, or a typed error
```

Three errors, for three different answers: `AccessDenied` (the visitor's token, with its `reason`), `AccessKeysUnavailable` (Cloudflare's keys can't be read right now) and `AccessNotConfigured` (the app's settings). None of them holds the token or what was in it. Settings and test keys are those of `kit/access`.

### `@jgb-solutions/kit/auth`: Better Auth, the same in every app

Sign-in set up once for every app: a username or email with a password, passkeys (also the way back into an account whose password is forgotten, since no email is ever sent), "Continue with Google" when its keys are set, roles with an admin panel, and the same session for the website (cookie) and the mobile app (`Authorization: Bearer`).

It needs `better-auth`, `@better-auth/passkey` and, since 0.9.0-beta.27, `effect` 4.2.2 (and `@orpc/server` for `kit/auth/orpc`). They are **optional peer dependencies**: install them in the apps that use auth, and an app that only uses `kit/access` never gets them.

```bash
bun add @jgb-solutions/kit better-auth @better-auth/passkey effect@4.2.2
```

```ts
import { betterAuth } from 'better-auth'
import { tanstackStartCookies } from 'better-auth/tanstack-start'
import { authSettings, standardAuthOptions } from '@jgb-solutions/kit/auth'
import { argon2idHasher } from '@jgb-solutions/kit/auth/bun' // on Bun (Workers keep Better Auth's scrypt); fallbackVerify for older hashes, concurrency to cap hashes at once

export const auth = betterAuth(
  standardAuthOptions({
    appName: 'Example',
    siteUrl: 'https://app.example.com',
    settings: authSettings(process.env), // BETTER_AUTH_SECRET, SIGN_UP, ADMIN_EMAILS, GOOGLE_*
    database: drizzleAdapter(db, { provider: 'sqlite', schema }),
    admin: { ac, roles, defaultRole: 'user', adminRoles: ['admin'] }, // the app's permissions
    takenUsernames: (candidates) => findUsedUsernames(candidates), // one query
    usernameFallback: 'member',
    usernameChanges: {}, // usernames can change: the left one held 30 days, one change in 30 days (needs the usernameHold table)
    reservedUsernames: ['example'], // the app's own, on top of RESERVED_USERNAMES
    localOrigins: ['http://localhost:5173'],
    password: argon2idHasher(),
    beforeDeleteUser: (user) => deleteEverythingOf(user.id),
    lastPlugin: tanstackStartCookies(),
  }),
)
```

What the preset sets:

- **Passwords:** 12 to 128 characters, with no email verification and no reset link (no email is ever sent). `SIGN_UP=off` closes sign-up; existing accounts still sign in.
- **Usernames** (Better Auth's username plugin): 3 to 30 characters, lower-case letters, digits, dots and underscores. An account made without one (Google) gets one from its name, with a number when it's taken.
- **Passkeys** for the site, the `localOrigins` and the Android app (`androidCertSha256`). With `passkeyOrigin: 'request'`, the request's own origin instead (the site, previews and any local port; one of `trustedBaseUrl`'s hosts), for apps without an Android app.
- **Google**, when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set. `GOOGLE_MOBILE_CLIENT_IDS` adds the apps' clients, for ID-token sign-in. A new Google address makes a new account with a confirmed address. Joining existing accounts is "merge only confirmed" (see below).
- **Roles:** Better Auth's admin plugin, with the app's access control. A new account whose address is in `ADMIN_EMAILS` starts as admin when it's created with Google (a confirmed address); a sign-up with that address by email and password starts as an ordinary user, so nobody can claim an admin's address first. Other first admins are promoted from the server (the app's admin script).
- **The mobile app:** the bearer plugin.
- **Limits:** 60 requests a minute, tighter on sign-in, sign-up, passkeys and password changes (`RATE_LIMIT_RULES`). Counts go in the database, or in a counter store with `rateLimitStorage: counterRateLimit(() => redis)`, which counts in the server's memory while the store is down (`memoryRateLimit()` on its own suits a single server).
- **Sessions:** 30 days, renewed daily, with a 5-minute cookie cache. The base URL is the request's host only for the site or a local host; anything else falls back to the site.
- **One lookup per request** (`oneLookup`), for an app that turns the cookie cache off so that a role or a suspension counts at once. Each "who is signed in?" is then a trip to the database, several for one page; this asks once and shares the answer inside that request only. A change made through Better Auth in the same request is asked about again. Wrap the adapter, `database: oneLookup(drizzleAdapter(…), requestNow)`, where `requestNow` gives the same object all through a request and another one for the next (the `Request` itself), or null outside one. For a request that stays open and asks again later (a stream, a WebSocket), give null: it would never see a change made elsewhere. With Drizzle relations, `advanced: { ...options.advanced, database: { joins: true } }` puts the session and its user in one query; `options` is what the preset gave, and its `advanced` must stay, since the rate limits read the visitor's address with it.
- **Origins:** the site's own pages. Pages on `localhost` and `127.0.0.1` count only for a server that is reached at such an address itself (development, browser tests), never for the live site. A proxy in front of the live server has to pass the site's own `Host`. What an app lists in `trustedOrigins` counts, except `localhost:*` and `127.0.0.1:*` with `http` or `https`.

#### Google and existing accounts: merge only confirmed

The app never sends email, so an address typed at sign-up is never confirmed. Someone could sign up first with another person's address and a password they know. So **"Continue with Google" joins an existing account with the same address only when that account's address is confirmed**: it was made with Google, or by an admin. Otherwise Better Auth refuses, and the app shows the way in:

1. **On the sign-in page**, the refusal arrives as `?error=account_not_linked` after Google's redirect, or as an error body from an ID-token sign-in. `authErrorCode(answer)` (`kit/auth/rules`) turns either into `ACCOUNT_NOT_LINKED`. The page says: _An account with this address already exists. Sign in with your password, then connect Google from your account page._
2. **On the account page**, "Connect Google" calls Better Auth's `/link-social` for the signed-in person: `auth.api.linkSocialAccount({ body: { provider: 'google', callbackURL: '/account', errorCallbackURL: '/account' }, headers })` on the website (go to the `url` it returns), or `auth.linkGoogle(idToken)` in the app. The Google address may differ from the account's (username accounts have a placeholder address). Every session of the account stays (the owner proved both sides), and the account takes Google's picture if it had none. From then on, "Continue with Google" signs into it.
3. A Google account that already belongs to another account gives `GOOGLE_ALREADY_LINKED`. A Google address Google didn't verify gives `GOOGLE_EMAIL_NOT_CONFIRMED`.

When a Google sign-in joins a confirmed account that also has a password, every session of that account ends: one someone else held doesn't carry on. A browser signed into another account counts as such a sign-in, not as the owner connecting.

Everything the preset uses is exported on its own, for an app that needs a different mix (`authSettings`, `trustedBaseUrl`, `passkeyOrigins`, `androidOrigin`, `assetLinks`, `googleProvider`, `CONFIRMED_ACCOUNT_LINKING`, `freeUsername`, `afterAccountSaved`, `pictureFromIdToken`, `signedInFlagHook`, `asPublicRequest`, `toAuthUser`). What stays in the app is its own: its name and address, database and schema (`bunx auth@latest generate`), roles and permissions, texts, pages, and its Google, Android and Access identifiers.

#### `kit/auth/orpc`: the person in `context.user`

```ts
import { authMiddleware } from '@jgb-solutions/kit/auth/orpc'

const { withUser, requireUser, requireAdmin } = authMiddleware({
  viewer: async () => toAuthUser((await auth.api.getSession({ headers }))?.user, roleOf), // cookie or Bearer
  canOpenAdmin,
  adminCheck: async () => (await verifyAccess(headers, access)).ok, // optional: Cloudflare Access too
})
```

`requireUser` answers `UNAUTHORIZED`, and `requireAdmin` answers `FORBIDDEN` for a role that can't open the admin panel or a failed `adminCheck`. Both mark the answer `private, no-store`.

#### `kit/auth/rules`: the same rules in the browser

`USERNAME`, `PASSWORD`, `usernameProblem`, `isPlaceholderEmail`, `placeholderEmail`, `defineRoles({ roles, defaultRole, adminPanel })` (`roleOf`, `canOpenAdmin`, `isRole`), the `AuthUser` type, `authErrorCode` with `ACCOUNT_NOT_LINKED`, `GOOGLE_ALREADY_LINKED` and `GOOGLE_EMAIL_NOT_CONFIRMED`, `avatarSrc` (https pictures only, sized) and `avatarInitials`. For username changes: `usernameDraft`, `usernameLookalike`, `isReservedUsername`, `RESERVED_USERNAMES` and `USERNAME_CHANGE_CODES`.Also `usernameErrorCode` (a username's problem as Better Auth's code: `USERNAME_TOO_SHORT`, `USERNAME_TOO_LONG`, `INVALID_USERNAME`), `displayNameProblem(name, max = 50)`, `defineSignInReasons(list)` (an allow-list for `?reason=` or `#done=`: `reasonOf(value)` answers a listed code or undefined), and `safeRedirect(value)` / `isSafeRedirectPath(path)` for "back to where you were" after sign-in: a path on this site only, refusing `//host`, backslashes and control characters, also percent-encoded. No dependencies.

#### `kit/auth/server`: accounts on the server, answering codes

Sign-in, sign-up, passwords, passkeys, Google, deleting one's own account and the admin's user management, framework-free. Give it the Better Auth instance and the request's headers; call it from server functions or oRPC procedures. Failures are codes (`{ ok: false, code }`), Better Auth's own or `AUTH_SERVER_CODES`, for the app to word.

```ts
import { authServer } from '@jgb-solutions/kit/auth/server'

const accounts = authServer({
  auth: getAuth,
  headers: getRequestHeaders,
  roleOf,
  canOpenAdmin,
  rateLimit: { storage: rateLimitStorage }, // required: the store given to standardAuthOptions; 'off' only for E2E
})

await accounts.viewer() // the signed-in person, or null (also when suspended); { fresh: true } skips the cookie cache
await accounts.signIn({ login, password }) // username or email; a placeholder address never signs in
await accounts.signUp({ username, password, email }) // no email: a placeholder address
await accounts.changePassword({ currentPassword, newPassword }) // signs out the other devices
await accounts.recentPasskey() // { recent }: signed in with a passkey in the last 5 minutes, so the old password isn't needed
await accounts.newPassword({ newPassword }) // then: a new password for someone who forgot theirs; signs out the other devices
await accounts.passkeys() // newest first
await accounts.checkUsername({ username }) // the live check (after ~300 ms of no typing): free, taken, same or invalid with its code
await accounts.changeUsername({ username }) // USERNAME_IS_ALREADY_TAKEN, USERNAME_CHANGED_RECENTLY, USERNAME_IS_IMMUTABLE…
await accounts.usernameStatus() // { nextChangeAt }: when the next change is allowed (null: now)
await accounts.googleStartUrl({ redirect, home: '/account', signInPath: '/sign-in' }) // redirect checked with safeRedirect
await accounts.deleteOwnAccount({ password }) // without a password (Google): a sign-in from the last 5 minutes, else REAUTH_REQUIRED
await accounts.removePasskey(id) // a sign-in from the last 5 minutes, else REAUTH_REQUIRED
await accounts.admin.listUsers({ page, pageSize: 25, search })
await accounts.admin.ban({ userId }) // also setRole, unban, resetPassword: never on the admin's own account
```

**Changing a username.** Built on Better Auth's username plugin: the live check is its /is-username-available, the change its /update-user with `username`. With `usernameChanges`, the kit adds: the check answers signed-in people only (nobody lists usernames from outside; 30 checks a minute, 5 changes a minute); reserved names (`RESERVED_USERNAMES` and `reservedUsernames`, compared by `usernameLookalike`, so "Adm1n" and "a.dmin" count) are taken everywhere, sign-up and Google's automatic usernames included; the username someone leaves is held for them `holdDays` (30), so nobody else can take it to pass as them, and they can take it back at any time (an undo); one change per `changeEveryDays` (30); the display username is always the username in the case it was typed. Usernames are ASCII and checked before lower-casing, so Unicode look-alikes are invalid. Held names live in the `usernameHold` table (Better Auth's migrations, or your Drizzle schema: `id`, `username` unique, `user_id` → user, `changed_at`, `until`). Without `usernameChanges`, usernames are fixed after sign-up (USERNAME_IS_IMMUTABLE) and reserved names are still refused at sign-up. `usernameDraft(draft, current)` (kit/auth/rules) is the browser half of the live check.

**What `/api/auth` answers.** Only the addresses the kit's sign-in uses: the phone app's, passkeys, and Google's way back. The rest of Better Auth is a 404 there and is reached through your own server code (`authServer`, `auth.api`). An endpoint that browsers must call, from one of your plugins for example, goes in `openPaths: ['/its-path']`. A closed one that is asked for is logged once, by its path only. An app with a phone app proves the version against its released build first: sign in, restart, sign out, delete the account.

**A forgotten password and a passkey.** For 5 minutes after a passkey sign-in, that session can set a new password (`newPassword`, once) or delete the account (`deleteOwnAccount({})`) without the old password. It counts only when the device checked the person, and the passkey is at least 7 days old or was added within an hour of the account being made. `recentPasskey()` says whether it counts, or why not (`PASSKEY_CODES`). Deleting an account always asks again.

**An address already in use.** With `askAddressOwner`, when Google confirms an address typed on an account that never confirmed it, the browser comes back to the sign-in page with `?error=address_in_use` (`ADDRESS_IN_USE` after `authErrorCode`), and the page asks "Is it yours?" (`AddressInUsePanel`, or your own with `kit/auth/address-text`'s words). `googleAddress()` gives the address, `connectGoogleAddress({ password })` is "yes" (with no password right after a passkey sign-in), `newGoogleAddressAccount()` is "no", and each answers where to go next (`redirect`). The account that loses its address is told once: `addressNotice()`, `addressNoticeSeen()`. `signUpEmail: 'none'` stops sign-up from taking an address at all, for an app that sends no email.

A phone app asks the same question with `askAddressOwner: { phone: true }` on the server and `signInWithGoogle(idToken, { nonce, askAddress: true })` in the app (`kit/auth/expo`). After `ADDRESS_IN_USE`: `googleAddress()`, then `connectGoogleAddress({ password })` or `({ passkeys })`, or `newGoogleAddressAccount()`; `AddressInUse` (`kit/account/native`) is the screen. The question rides on a cookie, as the passkey challenge does. An app build that doesn't ask, or a sign-in without a nonce, gets `ACCOUNT_NOT_LINKED`, as before.

**Rate limits.** The client's address comes from `ipAddressHeaders` (`cf-connecting-ip` by default): that header is trustworthy only when every request comes through Cloudflare. A server reachable directly must list the header its own proxy sets, or anyone can pick a new address per request. Better Auth limits only requests to its own routes (/api/auth/…), never a direct `auth.api` call, so a server function calling it is unthrottled. `authServer` counts each attempt itself, in the same store and under Better Auth's own keys (`<ip>|<path>`, the address read the way the instance reads it), so the two add up. Password sign-in also counts per login, through either door: `standardAuthOptions` adds `accountSignInLimit` (`ACCOUNT_SIGN_IN_RULE`, 30 in 15 minutes per login, its username and its address each, keyed by a hash), a Better Auth hook that runs for /api/auth requests and direct calls alike, so a new address per attempt doesn't reset it. It uses `rateLimitStorage` (in memory with the database store). `rateLimit: 'off'` throws on a production server unless E2E=1. Over the limit: `TOO_MANY_REQUESTS` with `retryAfter` in seconds (give both to `errorText(text, code, retryAfter)`, which says how many minutes).

**What a session keeps.** Not the internet address or the browser it was made from: Better Auth saves both, and the preset leaves them empty. `keepSessionOrigin: true` keeps them, for an app that shows people where they are signed in; its privacy page has to say so.

**Sign-up tries.** A form that is refused before an account is made (a taken username, a short password, half an email address) counts as a try, not as a sign-up, so looking for a free username doesn't close sign-up. Tries have their own limit and also count with the live username check. For the phone app this needs `rateLimitStorage`; with the database store every try still counts as a sign-up. A sign-up's name follows `displayNameProblem`, and its picture is kept only when it is Google's.

Admin calls read the session fresh and go through `toAuthUser`, so a suspended admin is out at once. `authResult(fn)` turns any other Better Auth call into the same `{ ok, code }`.

#### `kit/auth/cache`: per-person pages stay out of shared caches

CDN cache keys ignore cookies, so a signed-in page stored once reaches the next visitor. `hasSession(cookieHeader, sessionCookieNames(prefix))` spots a session by exact cookie name (with Better Auth's `cookiePrefix`, if the app changed it). `privatePaths(['admin', 'account', 'sign-in'])` matches those pages and what's under them, in every language folder (`/fr/account`). `makePrivate(response)` sets `private, no-store` and drops `cdn-cache-control` and `cloudflare-cdn-cache-control`. `authRouteHandler(getAuth, { publicRequest })` serves `/api/auth/*` with every answer private.

#### `kit/auth/redis`: counters in Redis or a compatible store

`redisCounterStore(redis, 'app:')` is a counter store for `counterRateLimit`, with any client that has `incr` and `expire`. With Bun's `RedisClient` and ioredis, a count and its expiry are one step (a script: the store's user must be allowed to run `EVAL`); with another client they are two. When the store fails or takes more than two seconds, `incr` throws, and `counterRateLimit` counts in memory. For oRPC's Redis limiter, `evalWithFallback(() => redis.send('EVAL', …))` answers `RATE_LIMIT_SCRIPT_FALLBACK` (`[1, 0, 0]`: allowed, nothing counted) when the store fails or takes more than two seconds. From oRPC 2.0.0-beta.53 the old `[0, 0]` reads as refused, and every call failed.

Needs `effect`, exactly 4.2.2 (an optional peer dependency).

#### `kit/auth/browser`: passkeys and pending actions in the website

No dependencies: the app passes `@simplewebauthn/browser` in, loaded only when a passkey button is pressed.

```ts
import { afterSignIn, createPendingAction, passkeyClient, readSignedInFlag } from '@jgb-solutions/kit/auth/browser'

const passkeys = passkeyClient({ webauthn: () => import('@simplewebauthn/browser') }) // Better Auth's /api/auth/passkey
await passkeys.signIn() // { ok: true } or { ok: false, code } (CANCELLED, NETWORK, Better Auth's codes)
await passkeys.add('My laptop')

export const pending = createPendingAction<'favorite' | 'follow'>() // what a signed-out visitor tapped, in this tab only
pending.set({ kind: 'favorite', name: song.title, run: () => addFavorite(song.id) })
const done = await pending.finish('signed-in') // after sign-in: runs it, answers its kind
location.assign(afterSignIn(redirect, done)) // …#done=favorite for the confirmation
readSignedInFlag('example_in') // the readable flag cookie standardAuthOptions sets (a hint; the server checks)
```

#### `kit/auth/expo`: the mobile app

```ts
import { randomUUID } from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import * as Passkeys from 'react-native-passkeys'
import { createMobileAuth } from '@jgb-solutions/kit/auth/expo'

// randomId: Hermes has no global crypto; sign-up without an email needs one for its placeholder address.
export const auth = createMobileAuth({
  origin: 'https://app.example.com',
  storage: SecureStore,
  tokenKey: 'example.session',
  fetchMe,
  randomId: randomUUID,
})

const session = useSyncExternalStore(auth.subscribe, auth.getSession)
await auth.signIn('maria', password) // or an email address
const nonce = await auth.googleNonce() // { ok: true, nonce } (single use) or { ok: false, code }: report the code
await auth.signInWithGoogle(idToken, nonce.ok ? { nonce: nonce.nonce } : {}) // from the app's Google Sign-In SDK, asked with the nonce
await auth.linkGoogle(idToken) // signed in: connect Google from the account screen
await auth.signInWithPasskey(Passkeys)
new RPCLink({ url, headers: auth.authHeaders, interceptors: [forgetDeadToken] }) // Bearer on every RPC call

async function forgetDeadToken(options) {
  const sent = auth.authHeaders()
  try {
    return await options.next()
  } catch (error) {
    await auth.handleUnauthorized(error, sent)
    throw error
  }
}
```

`restore()` at launch checks the saved token with the server. Offline, the session is `unverified`: never signed in (show signed-out or cached screens) and `restore()` again when back online. Any UNAUTHORIZED answer passed to `handleUnauthorized` forgets the token. Give it the headers the call was sent with: an answer that comes after a new sign-in then leaves the new session alone.

A sign-in or sign-up the server accepted answers `{ ok: true }`, even when the connection drops before the app knows who it is. The session is then `unverified`, and `restore()` finishes the sign-in. `{ ok: true, notSaved: true }` means the phone's secure storage refused the token: they are signed in until the app is closed.

On Android, `googleIdToken(nativeModule, webClientId, nonce)` gets the ID token from the phone's Google account sheet (the app's own Credential Manager module: `signIn(serverClientId)` answering `{ idToken }`, rejecting with `ERR_CANCELLED` or `ERR_NO_ACCOUNT`). It answers `{ ok: true, idToken }`, or `CANCELLED`, `NO_GOOGLE_ACCOUNT`, `GOOGLE_UNAVAILABLE` (no module or client ID), or `GOOGLE_FAILED` with a `detail` for the error tracker.

Failures come back as codes (`INVALID_USERNAME_OR_PASSWORD`, `ACCOUNT_NOT_LINKED`, `GOOGLE_ALREADY_LINKED`, `TOO_MANY_REQUESTS`, `NETWORK`, `CANCELLED`…), and the app words them. The module has no dependencies: the app passes in its secure storage and passkey modules.

### `@jgb-solutions/kit/i18n`: four languages, one set of rules

English, French, Spanish and Haitian Creole (`en`, `fr`, `es`, `ht`) for websites and Expo apps. No dependencies and no framework: it runs in browsers, Workers, Bun and Hermes. English has no URL prefix; the others live under `/fr`, `/es` and `/ht`.

```ts
import {
  createTranslator,
  defineCatalog,
  localizedPath,
  alternates,
  negotiate,
  suggestLocale,
  switchTarget,
  localeFromPath,
  LOCALE_COOKIE,
} from '@jgb-solutions/kit/i18n'

// English is the source: write it `as const`, so keys and {placeholders} are typed.
export const en = {
  home: { title: 'Welcome', greeting: 'Hello, {name}!' },
  items: { count: { one: '{count} item', other: '{count} items' } },
} as const

// A translation has the same shape. A missing key, or an extra key, is a type error.
export const fr = defineCatalog<typeof en>()({
  home: { title: 'Bienvenue', greeting: 'Bonjour, {name} !' },
  items: { count: { one: '{count} article', other: '{count} articles' } },
})

const t = createTranslator('fr', fr, en) // en answers when a fr leaf is empty
t('home.greeting', { name: 'Ana' }) // 'Bonjour, Ana !'
t('items.count', { count: 1200 }) // '1 200 articles' (plural rules and number format of the locale)
// Without Intl.PluralRules (Hermes on Android), the same plural forms come from cldrPluralCategory.
t('home.greeting') // type error: needs { name }

// SEO: one URL per language, and the hreflang links for <head>.
localizedPath('/about', 'es') // '/es/about'
alternates('/about', 'https://example.com') // en, fr, es, ht and x-default

// The language rule (2026-12-13): a prefixed address (/fr, /es) is always honoured; on an unprefixed one, the
// browser moves the visitor once, after the page shows, to their saved or preferred language. Never a server
// redirect, so each address stays one cacheable page and crawlers are never moved.
const target = switchTarget({
  current: localeFromPath(location.pathname),
  chosen: cookieValue, // LOCALE_COOKIE
  acceptLanguage: navigator.languages.join(','),
  fromOwnSite: document.referrer.startsWith(location.origin + '/'),
})
// null: stay. 'fr': set the LOCALE_COOKIE cookie to 'fr', then location.replace(localizedPath(path, 'fr')).

// Or offer instead of moving: a "View this page in Español?" bar.
const offer = suggestLocale({ acceptLanguage: request.headers.get('accept-language'), current: 'fr', chosen: cookieValue })
```

A project with fewer languages, or another one first, binds the same helpers to its own set, once:

```ts
// packages/core/src/locales.ts: import these everywhere, not the top-level ones.
import { defineLocales } from '@jgb-solutions/kit/i18n'

export const {
  LOCALES,
  DEFAULT_LOCALE,
  LOCALE_NAMES,
  isLocale,
  localeFromPath,
  stripLocale,
  defaultLocaleRedirect,
  localizedPath,
  alternates,
  negotiate,
  suggestLocale,
  switchTarget,
} = defineLocales({ locales: ['en', 'fr', 'es'], defaultLocale: 'en' })
export type Locale = (typeof LOCALES)[number] // 'en' | 'fr' | 'es'
```

A language left out has no pages (`/ht/a` is an ordinary path, a 404 for the app), no hreflang link, and is never offered.

Also: `localeFromPath`, `stripLocale`, `defaultLocaleRedirect` (the 301 target for an `/en/…` address), `isLocale`, `negotiate`, `LOCALES`, `LOCALE_NAMES` (each language in its own words). Placeholders are `{name}`; a plural leaf has `one` and `other` (plus `zero`, `two`, `few`, `many` where a language needs them) and takes `count`. Keep the catalogs honest in a test with `checkCatalog(en, fr)`: it lists missing and extra keys, empty strings, plurals without `other`, and placeholders that differ from English.

#### `@jgb-solutions/kit/i18n/names`: country, month and weekday names

The same words on the server, in every browser and in the Expo app. Never `Intl.DisplayNames` or `Intl.DateTimeFormat` month and weekday names for these: for Haitian Creole, Bun and Safari print "M09" and bare codes, Chrome uses the visitor's language, and Hermes has no `Intl.DisplayNames`, so the page fails to hydrate.

```ts
import { countryName, countriesByName, monthName, weekdayName } from '@jgb-solutions/kit/i18n/names'

countryName('US', 'fr') // 'États-Unis'
countryName('us', 'ht') // 'Etazini'
countryName('ZZ', 'en') // null: fall back to the data's own name, never show the code
countriesByName('es') // [{ code: 'AF', name: 'Afganistán' }, …] in Spanish alphabetical order

const date = new Date('2026-09-06T12:00:00Z')`${date.getUTCDate()} ${monthName(date.getUTCMonth(), 'ht')} ${date.getUTCFullYear()}` // '6 septanm 2026'
weekdayName(date.getUTCDay(), 'fr', 'short') // 'dim.'
```

250 countries (ISO 3166-1 alpha-2, plus XK). English, French and Spanish from CLDR 49; Creole from a hand-kept list (drafts awaiting a native speaker's review), with English for the countries it doesn't name. About 6 kB gzipped, in its own entry. `bun run generate:names` rebuilds the tables.

### `@jgb-solutions/kit/admin/frame`: the shared admin look (React 19)

A top bar, the sections in a column (a drawer under 1040 px), a page header, toasts and a list page. New admins start here; the older components are in `kit/admin`, below.

```tsx
import '@jgb-solutions/kit/tokens.css'
import '@jgb-solutions/kit/tokens/themes/admin.css'
import '@jgb-solutions/kit/ui/core.css'
import '@jgb-solutions/kit/admin/frame.css'
import '@jgb-solutions/kit/admin/list.css' // only with a list page
import { AdminFrame } from '@jgb-solutions/kit/admin/frame'
import { Button } from '@jgb-solutions/kit/ui'

export function AdminLayout({ pathname, username, children }: { pathname: string; username: string; children: React.ReactNode }) {
  const { theme, switchTheme } = useTheme() // your app's own
  return (
    <AdminFrame
      brand={{ name: 'Example admin', href: '/admin' }}
      pathname={pathname}
      nav={{
        main: [
          { key: 'home', label: 'Overview', to: '/admin', exact: true },
          { key: 'people', label: 'People', to: '/admin/people', badge: 3, badgeTone: 'warning' },
        ],
        links: [{ key: 'site', label: 'View the site', to: '/' }],
      }}
      account={
        <>
          <Button variant="ghost" size="sm" onClick={switchTheme}>
            Theme: {theme}
          </Button>
          <span data-slot="admin-topbar-name">{username}</span>
        </>
      }
    >
      {children}
    </AdminFrame>
  )
}
```

- **Light and dark** follow the device, or `scheme`. When your page's root already carries `data-kit-theme="admin"` and a saved `data-theme`, pass `themed={false}` and the frame follows it.
- **`account`** is the right side of the dark top bar, for your own buttons. kit/ui's components take the bar's colours there, in light and dark.
- **Links** stay on this site: a path that starts with one `/`. Give `renderLink` for the app's router. Anything else is drawn as text.
- **Lists:** `ResourceIndex` and `FilterBar` draw it, and `parseListQuery(search, spec)` keeps its state in the address. `useAdminToast()` shows a toast from any page inside the frame.
- **Words** in English, French, Spanish and Haitian Creole: `adminFrameText*` and `adminListText*`.
- **Another framework** (Svelte): import the stylesheets and write the same `data-slot` attributes. `data-kit-theme="admin"` and `data-density="compact"` go on the frame's root.

### `@jgb-solutions/kit/admin`: the admin panel (React 19)

The admin panel kit for JGB Solutions apps: a React shell, data blocks (sortable tables, rows per page), forms and SVG charts, styled once, accessible (WCAG 2.1 AA), phone-ready, light and dark. Each app builds its own pages from it. It was `@jgb-solutions/admin` until 0.1.5; from kit 0.3.0 it lives here (`import … from '@jgb-solutions/kit/admin'`).

#### What it is, and what it isn't

- **In:** the shell, navigation, data blocks, forms, actions and charts every admin needs.
- **Not in:** any app's pages, data, roles or rules. Components take data and callbacks; the app fetches, checks permissions on the server, and decides what happens. No business logic, secrets, app IDs or infrastructure details.

The look, "Bento + Daylight's details" (2026-11-24): rounded tiles of different sizes on a tinted canvas, a dark hero tile, a floating dark sidebar and a floating dock on phones, with a labelled sidebar, real table headers, an inline role picker and an activity feed.

#### Use

```sh
bun add @jgb-solutions/kit
```

React 19 is an optional peer dependency: only kit/admin needs it. Import the stylesheet once, and load the two fonts (or let the fallbacks stand in):

```tsx
import '@jgb-solutions/kit/admin/styles.css'
import { AdminShell, PageHeader, Button, TopSearch, ThemeToggle, icons } from '@jgb-solutions/kit/admin'
// Fonts: Bricolage Grotesque (700, 800) and Figtree (400, 500, 600), from Google Fonts or self-hosted.

export function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AdminShell
      app={{ name: 'Example', mark: 'E' }}
      brand="#6b4ce6"
      nav={[
        {
          label: 'Manage',
          items: [
            { key: 'overview', label: 'Overview', href: '/admin', icon: <icons.home />, current: true },
            { key: 'users', label: 'Users', href: '/admin/users', icon: <icons.users />, count: 2481 },
          ],
        },
        { placement: 'end', items: [{ key: 'settings', label: 'Settings', href: '/admin/settings', icon: <icons.gear /> }] },
      ]}
      user={{ name: 'Maya Reyes', role: 'Admin' }}
      // With a router, render its own link: renderLink={({ item, children, ...rest }) => <Link to={item.href} {...rest}>{children}</Link>}
    >
      {children}
    </AdminShell>
  )
}
```

Every class is prefixed `ja-` and every token lives on `.ja-root` (AdminShell's element): the admin never restyles the rest of the app.

#### Components

##### Shell

- `AdminShell`: the frame. Desktop: the floating dark sidebar. At 760 px and below: a top bar (the app's mark, the theme switch, `mobileActions`) and the floating dock. Holds the theme and the app's brand colour.
  - `brand`: a hex colour. Text on it (buttons, the current page) is white or ink, whichever reads better (`inkOn`).
  - `nav`: sections of items (`key`, `label`, `href`, `icon`, optional `count`, `current`). Sections with `placement: 'end'` sit at the bottom.
  - `dockItems`: the keys the phone's dock shows (at most 5; default the first 5).
  - `renderLink`: renders a link with the app's router. Default `<a href>`.
  - Theme: light, dark or the system's (default). Remembered in this browser, or controlled with `theme` and `onThemeChange` (e.g. kept in a cookie so the server renders it). Server rendering shows `defaultTheme` ("system": the CSS follows the system's dark mode with no script).
- `Sidebar`: collapses to an icon rail, remembered per browser. In the rail, labels become tooltips and stay the links' names; counts over 99 show as "99+".
- `Dock`: up to 5 items, icon over label.
- `PageHeader`: the page's one h1, a line of context, desktop-only `tools` (search, theme, notifications) and `actions` (one primary).
- `TopSearch`, `useAdminTheme()`.
- `ThemeToggle`: Light, Dark or Match system, a radio group. The phone's top bar has one; put another in the sidebar with `sidebarFooter={<ThemeToggle tone="night" />}` (names shown; one cycling button when the sidebar is collapsed).

##### Data blocks

- `Bento` and `Tile` (`span` of 12, `rowSpan`, `phoneSpan` of 2, `tone="plain" | "night" | "sun"`, optional `title` and `actions`); a titled tile is a region named by its title).
- `StatTile`: label, number, `delta` (up or down, coloured by whether it's good news), `note`, and a `Meter` or `AvatarStack` inside.
- `HeroChartTile`: the dark tile with the big number, its delta, a period switch (`SegmentedControl`) and a `LineChart`.
- `DataTable`: column headers, any cell (`PersonCell`, `StatusBadge`, `RowAction`…), rows that become cards on phones (each column's `phone` setting places it), skeleton rows while loading, an empty state that says what to do, and a one-second highlight for changed rows (`flash`). `FilterTabs` and `Pagination` sit around it (`Pagination` can offer "Rows per page" with `pageSize` and `onPageSize`; `PageSize` alone goes beside a keyset pager). Sortable columns: give a column `sort` (`compare: byText(...)` or `byNumber(...)`, `first: 'desc'` for numbers), keep the sort in the app (`sort`, `onSortChange`, e.g. in the URL), and pass `sortRows` when the table holds all the rows; for a long list, sort on the server and pass the page. Phones get a "Sort by" list.
- `ActivityFeed`: icon, sentence and time, grouped by day; loading and empty states.
- `LineChart`: one series, a fading fill, the last point marked, labels underneath, and a table of the values for screen readers.

##### Forms and actions

- `TextInput`, `TextArea`, `Select` (native), each with its `label`, `hint` and `error` tied to the control; `Field` does the same for any other control; an error is read out when it appears. Put a form inside a tile in `<form className="ja-form">`.
- `Checkbox`, and `Switch` for settings that apply at once (`role="switch"`).
- `ConfirmDialog`: the browser's own `<dialog>` (focus stays inside, Escape and the backdrop cancel, focus returns), a button that names the action ("Suspend Leo Martin"), destructive styling.
- `useToast()`: `toast.done('Suspended Leo Martin.')` (gone after 4 s) and `toast.error(…)` (stays until dismissed); above the dock on phones.
- `RolePicker`: an inline role select for a table row; roles listed in `confirm` ask first ("Make Ada Okafor an Admin?").
- `BanControl`: suspend with an optional reason, after a confirmation, or restore.

##### Charts (SVG, no chart library)

- `LineChart`: one series, a fading fill, the last point marked, labels underneath (`color="sun" | "brand"`).
- `BarChart`: one series, or two (this period and the last, with a legend).
- Both stretch to their tile, take an accessible `label`, and add a table of the values for screen readers.

##### Basics

- `Button` (`primary`, `quiet`, `danger`; `small`), `IconButton` (always named by `label`; optional `dot`).
- `Avatar`: a picture or initials, with a colour pair kept per name.
- `icons`: a small line-icon set (24×24, `currentColor`). Any other icon works as a ReactNode.

#### Design tokens

CSS custom properties on `.ja-root`, light by default, dark with `data-theme="dark"` or the system's dark mode. Apps set `--brand` (AdminShell's `brand`); the rest are the kit's.

| Token                         | Light                             | Dark                              | Use                                                                  |
| ----------------------------- | --------------------------------- | --------------------------------- | -------------------------------------------------------------------- |
| `--brand`                     | the app's (example `#6b4ce6`)     | same                              | current page, primary buttons, meters, links                         |
| `--brand-ink`                 | white or ink, picked for contrast | same                              | text on `--brand`                                                    |
| `--sun` / `--sun-ink`         | `#ffc84a` / `#4a3500`             | same                              | the kit's highlight: the hero chart line, one highlight tile, badges |
| `--canvas`                    | `#eceaf6`                         | `#121022`                         | page background                                                      |
| `--tile` / `--tile-sunk`      | `#ffffff` / `#f6f5fb`             | `#1c1930` / `#24203a`             | tiles, inputs; rows and fields inside tiles                          |
| `--night`                     | `#1f1b33`                         | `#0d0b18`                         | sidebar, hero tile, dock, toasts                                     |
| `--ink` / `--muted`           | `#1c1930` / `#6b6785`             | `#f1effa` / `#a39fbf`             | text, secondary text                                                 |
| `--line`                      | `#e4e1f0`                         | `#2e2a47`                         | control borders                                                      |
| `--good` / `--warn` / `--bad` | `#158150` / `#946200` / `#b42318` | `#4cc38a` / `#f0b429` / `#ff7a6b` | status: active, invited, suspended; deltas                           |

Every text pair meets WCAG AA; `src/contrast.test.ts` checks them, and the E2E tests run axe in light and dark. Two values differ slightly from the approved mockup for that reason: `--muted` (`#6d6987` was 4.39:1 on the canvas) and `--good` (`#18915a` was 3.7:1 on rows).

Type: Bricolage Grotesque (700/800) for titles and numbers (`tabular-nums`), Figtree (400/500/600) for the rest. Sentence case everywhere. Shape: tiles 24 px (20 on phones), controls 12 px, pills. Motion only in answer to an action, and none with `prefers-reduced-motion`.

### `@jgb-solutions/kit/account`: the sign-in and account pages (React 19, and Expo)

One sign-in, sign-up and account layout for every app, chosen by the owner (2026-12-04): the same field order, buttons, links and wording rules everywhere, on the web and in Expo. Each app changes only the look (colours, fonts, radius) and the words.

- **In:** the sign-in, sign-up and "signed in" cards, and the account page (Profile, the app's own cards, Passkeys, Google, Password, Delete account), in a fixed order.
- **Not in:** sign-in itself. Every button calls the app's action, which answers `{ ok: true } | { ok: false, code }` (`kit/auth/server`'s `AuthResult`). The kit words the code with the app's `AccountText` (`errorText`), and never shows a raw error. On success the app goes where it wants; the panel stays busy until it does.

```tsx
import '@jgb-solutions/kit/account/styles.css'
import { AccountRoot, SignInPanel, accountTextEn } from '@jgb-solutions/kit/account'

export function SignInPage() {
  return (
    <AccountRoot scheme="dark" theme={{ brand: '#d42320', radiusButton: '12px' }}>
      <SignInPanel
        text={accountTextEn}
        reason={reasonText} // "Sign in to save it to your favorites", or undefined
        initialError={search.error} // Google's ?error= code
        google={() => startGoogleSignIn({ data: { redirect } })} // leave out when Google is off
        passkey={signInWithPasskey}
        onSignIn={(input) => signIn({ data: input })}
        signUpHref="/sign-up"
        renderLink={({ href, className, children }) => (
          <Link to={href} className={className}>
            {children}
          </Link>
        )}
      />
    </AccountRoot>
  )
}
```

`SignUpPanel` and `SignedInPanel` work the same way. `AccountPage` takes the person, the passkeys, and one action per change; `afterProfile` holds the app's own cards (notifications, a callout). Deleting an account asks for the password, or, for an account made with Google, a Google sign-in from the last 5 minutes (`confirm: { mode: 'reauth', fresh, onReauth }`, matching `authServer`'s `REAUTH_REQUIRED`). The sections (`ProfileSection`, `PasskeysSection`, `GoogleSection`, `PasswordSection`, `DangerSection`) are exported for a page that needs them apart.

**Words:** `AccountText` holds every string; words with a number or a name are functions. Pass a translation, or `{ ...accountTextEn, … }` with a few lines changed. Dates print in UTC, so the server and the browser print the same.

**Look:** `AccountRoot`'s `theme` sets these tokens (CSS variables on `.jac-root`; every class is prefixed `jac-`, so nothing outside changes). Light by default, dark with `scheme="dark"` or the system's dark mode (dark by default is a near-black grey). `brandInk` is picked for contrast when the brand is a hex colour.

| Theme key                                       | Token                                        | Light default                     | Dark default                      |
| ----------------------------------------------- | -------------------------------------------- | --------------------------------- | --------------------------------- |
| `brand` / `brandInk` / `brandText`              | `--jac-brand` / `-brand-ink` / `-brand-text` | `#2f54c8` / white / `#2a4bb3`     | same / same / brand mixed light   |
| `page` / `surface` / `raised`                   | `--jac-page` / `-surface` / `-raised`        | `#f4f4f6` / `#ffffff` / `#ececf0` | `#0b0b0e` / `#15151a` / `#212127` |
| `line` / `fieldLine`                            | `--jac-line` / `-field-line`                 | `#dcdce3` / `#a9a9b4`             | `#2d2d34` / `#55555e`             |
| `ink` / `muted`                                 | `--jac-ink` / `-muted`                       | `#17171c` / `#5b5b66`             | `#eeeef1` / `#aaaab2`             |
| `good` / `warn` / `bad` / `info`                | `--jac-good` / `-warn` / `-bad` / `-info`    | AA on cards                       | AA on cards                       |
| `radiusCard` / `radiusControl` / `radiusButton` | `--jac-radius-card` / `-control` / `-button` | 16px / 12px / 12px                | same                              |
| `fontDisplay` / `fontBody`                      | `--jac-font-display` / `-body`               | the system's sans                 | same                              |

Google's button keeps Google's own white style and mark in every theme (its branding rules).

#### `kit/account/native`: the same screen in Expo

`SignInOrUp` (sign-in and sign-up on one screen, with the mode link), `AccountProfile` (the profile, passkeys, Google, the app's `links`, Sign out, and Delete account behind a second step) and the pieces (`NativeField`, `NativeButton`, `NativeGoogleButton`, `NativeNotice`, `NativeError`, `NativeAvatar`). Same `AccountText`, same actions; the theme is a plain object (`accountNativeDark` or `accountNativeLight`, with your colours, radius and fonts). Needs `react-native` and `react-native-svg` (Google's mark), both optional peer dependencies.

### `@jgb-solutions/kit/shell/native`: the app shell for content apps (Expo)

The header, the menu drawer and the search screen of a content-heavy app with user accounts, in Expo. Everything in it is plain JavaScript (`Modal`, `Animated`, `PanResponder`), so an app gets it, and every fix to it, through an over-the-air update. It knows nothing about routing or data fetching: the app passes its path, colours, icons, menu items and search function.

- **Header:** `HeaderTitle` (the screen's title, shortened to the room left by the actions; while search is open it reads "Searching “term”") and `HeaderActions` (search, then the account button that opens the drawer, both on the right, 44 px touch areas). `DrawerButton` shows the person's avatar when signed in, an icon otherwise.
- **Drawer:** `SideDrawer` slides in from the right: a header row (avatar, name, a line under it), groups of `DrawerItem`s (icon, label, an optional value, `danger` for Sign out) and an optional footer. Back, a tap outside and a swipe right close it; the item's action runs after the drawer has closed; people who ask for less motion get no slide; screen readers land on the header row.
- **Search:** `SearchOverlay` opens under the header: the field, one row of exactly four equal chips (All and the app's first three content kinds), recent searches, then results grouped by kind (a few each, with See all) or one kind's list, paged as it scrolls. The query settles before searching, a result count is announced to screen readers, and Back closes it.
- **State:** `openDrawer`/`closeDrawer` and `openSearch`/`closeSearch` work from anywhere (opening one closes the other); call `leaveScreen(pathname)` on navigation so search closes when the person moves on.
- **Words:** `shellText(locale)` gives every string in English, French, Spanish and Haitian Creole; pass your own `ShellText` to change them.

```tsx
import { HeaderActions, HeaderTitle, SearchOverlay, ShellProvider, SideDrawer, createFetchSource, shellDark, shellText } from '@jgb-solutions/kit/shell/native'

const source = createFetchSource<'tv' | 'radio' | 'podcast'>({
  all: (query, signal) => api.search({ query }, { signal }), // { tv: hits, radio: hits, … }
  list: (kind, query, page, signal) => api.searchKind({ kind, query, page }, { signal }), // { hits, nextPage }
})

<ShellProvider value={{ theme: { ...shellDark, colors: { ...shellDark.colors, brand: '#e11d48' } }, text: shellText(locale), icon: (name, size, color) => <Icon name={name} size={size} color={color} /> }}>
  {/* in each screen's header */}
  <HeaderTitle>{title}</HeaderTitle>
  <HeaderActions pathname={pathname} avatar={user ? <Avatar /> : undefined} name={user?.name} />
  {/* once, at the root */}
  <SearchOverlay top={insets.top + HEADER_HEIGHT} bottomInset={insets.bottom} kinds={kinds} source={source} recents={recents} onOpen={(hit) => router.push(`/${hit.kind}/${hit.id}`)} placeholder={t.search} label={t.search} prompt={{ title: t.findTitle, body: t.findBody }} />
  <SideDrawer header={{ title: user.name, subtitle: user.email, avatar: <Avatar />, label: t.account, onPress: openAccount }} groups={[[{ key: 'favorites', icon: 'heart', label: t.favorites, onPress: openFavorites }]]} insets={insets} />
</ShellProvider>
```

- **Search source:** a `SearchSource` is two hooks, `useAll(query, enabled)` and `useList(kind, query, enabled)`. `createFetchSource` builds them from two plain fetch functions (newest request wins, a cancelled request is never an error, retry built in); an app with its own query cache (TanStack Query) can write the two hooks over it instead.
- **Icons:** the shell asks for `search`, `close`, `account`, `chevron` (pointing forward) and `history`, plus each `DrawerItem`'s `icon`; map them to your icon set in `icon`.
- **Recent searches:** the app keeps them (in its own storage) and passes `{ items, add, remove, clear }`; `parseRecent`, `withRecent` and `withoutRecent` hold the rules (8 kept, newest first, no duplicates, 100 characters at most, a broken saved value reads as empty).
- **Not covered:** the bottom tabs and the screens themselves, which stay the app's.

Needs `react` and `react-native` (optional peer dependencies). About 8 kB gzipped, held by `check:size`.

### `@jgb-solutions/kit/db`: a failed query's error, without its values (Drizzle on D1 and `bun:sqlite`)

```ts
import { withoutValues } from '@jgb-solutions/kit/db'

export const getDb = () => withoutValues(drizzle(env.DB, { schema }))
```

- The error says which query failed (its SQL) and the database's own reason, without the values, also where SQLite repeats one in its reason. Better Auth's queries, transactions and D1's batches included.
- On D1 it is a `FailedQuery`, with D1's error as `cause`; on `bun:sqlite` it stays SQLite's own, class and code included.
- It can't see values written into the SQL itself (`sql.raw`), a value the database changed before repeating it (a trigger with `lower()`), errors your own column types throw, queries through `db.$client`, or what your app logs on its own.
- It relies on how `drizzle-orm` 0.45 works inside: when a new version works another way, it throws where the handle is made. Not for Postgres or MySQL: it refuses those.

### `@jgb-solutions/kit/log`: any error as text that may be logged (any runtime)

```ts
import { forTheLog, safeError } from '@jgb-solutions/kit/log'

console.error('page failed:', forTheLog(error))
tracker.captureException(safeError(error))
```

- **A failed query** (Drizzle, SQLite, Postgres): its SQL, the code, and the table, column and constraint, never the values.
- **A failed check** (oRPC, Zod, whatever lists its `issues`): the places, never what was there. Each step is shown as `…` unless a schema names it, as `kit/orpc` looks up.
- Of the errors around one of these, only the name and code: they often repeat its message.
- **Any other error:** its name, code and message as they are, so keep what people gave you out of the messages you write. Fields hung on an error are never written, nor anything of a thrown object that isn't an error.
- What a trigger of your own says (`RAISE`) is passed on: keep values out of it too.
- Each error of the chain is there, with the place where it was thrown. It never throws.
- `safeError(error)` gives the error itself when it holds nothing of the kind, else a new one that says the same as the text.

### `@jgb-solutions/kit/orpc`: an oRPC server's errors, logged without what people gave it

```ts
import { logFaults, withoutAnswer } from '@jgb-solutions/kit/orpc'

new RPCHandler(router, { interceptors: [logFaults()], clientInterceptors: [withoutAnswer] })
createRouterClient(router, { interceptors: [withoutAnswer] })
```

- **`withoutAnswer`:** an answer that fails its procedure's `.output` check throws an error that holds the whole answer. This one says `items.list gave an answer its contract refuses, at: items.0.price` instead. Field names come from the schema's own description (Standard JSON Schema, which Zod has); a record's own key, or any key of a schema that can't describe itself, is `…`. The caller hears the same as before.
- **`logFaults({ log?, expected? })`** writes unexpected errors with `forTheLog`. Expected ones (`isExpected`: bad input, sign-in needed, not found, too many tries) are left out.
- Not covered: an answer that is streamed (an event iterator) is checked item by item later, outside both.

Needs `@orpc/server` (an optional peer dependency).

### `@jgb-solutions/kit/products`: the JGB Solutions products feed (any runtime)

The list of JGB Solutions products, read from `https://jgb.solutions/products.json` (`PRODUCTS_FEED_URL`), for a "More from JGB Solutions" screen or a footer.

- `parseProductsFeed(json)` checks the feed and returns typed `JgbProduct`s. It refuses a wrong version, a duplicate or badly formed id, and any site that isn't plain https. Text is trimmed and capped. An icon that isn't an https SVG or PNG becomes `null`. An app block with a bad or system scheme (`tel`, `sms`, `intent`, `https`…), or a store page outside the App Store and Google Play, counts as no app.
- `fetchProducts({ url?, timeoutMs?, signal?, fetch? })` downloads and checks the feed. It follows no redirects, accepts only 200, reads 256 kB at most and gives up after 8 seconds. It works on Hermes, which has no `AbortSignal.timeout`.
- `parseApps(json)` reads the feed's optional `apps` list (the Apps section, next to the websites): typed `JgbStoreApp`s with `id`, `product` (its website's id), `name`, `tagline`, `taglines`, `icon` and `stores`: an ordered list of `{ store, url }` (`googlePlay`, `appStore`, `galaxyStore`, `amazonAppstore`), one badge each in that order. It never throws; an older feed gives `[]`, an unknown store, a repeated one or a URL outside that store's own app pages (`APP_STORE_PREFIXES`) is dropped, and an app with a bad field, a repeated id or no store left is left out. `otherApps(apps, currentProductId)` hides your own app.
- `fetchProductsFeed(options)` downloads the feed once and returns `{ products, apps, categories }`, with the same limits as `fetchProducts`. Show the apps in their own "Apps" section, each with one official store badge per store (full, in the page's language, each store's own size rules), never the Play logo alone.
- `productTagline(product, locale)` gives a product's (or an app's) tagline in the screen's language: the feed's optional `taglines` map (`{ "fr": "…", "es": "…" }`, parsed into `product.taglines`) for that language or its main one (`es-MX` → `es`), else the English `tagline`. A malformed map or entry is left out, and each text is capped at 160 characters like `tagline`.
- `otherProducts(products, currentId)` drops the app you're in. `byCategory(products)` groups the rest in feed order.
- `productsText(locale, appName)` gives the screen's words in English, French, Spanish and Haitian Creole, with the app's name in the intro. Its `locale` field tells the screen which taglines to show; a hand-built text without it shows the English ones.
- `JGB_LOGO` and `jgbLogoSvg({ mark, word })` give the JGB Solutions logo as SVG. It accepts hex colours only.

### `@jgb-solutions/kit/products/effect`: the same feed, for an app written with Effect (servers and build scripts)

```ts
import { readProductsFeed } from '@jgb-solutions/kit/products/effect'

const program = readProductsFeed().pipe(Effect.catch((error) => Effect.logWarning(error.message).pipe(Effect.as(savedCopy))))
```

- `readProductsFeed({ url?, timeout?, retries?, fetch? })` gives `{ products, apps, categories }`, checked by the same code as `kit/products`, with the same limits. No answer, a slow one, a 429 or a 5xx is tried again, twice unless `retries` says otherwise.
- A feed without a single product is refused: it would empty a footer. `categories` holds the categories' names in other languages (`{ Games: { fr: 'Jeux' } }`), for `kit/products` too.
- Its errors have a type each: `ProductsUnreachable`, `ProductsTimeout`, `ProductsRefused` (with the `status`) and `ProductsInvalid`.
- Never for a page or a phone, where Effect would weigh more than the feed: `kit/products` needs none.

**In a build script** (Bun), `copyProducts` puts the products, the apps and their icons into the app's own files, so a page loads nothing from another site:

```ts
import { otherProducts } from '@jgb-solutions/kit/products'
import { copyProducts } from '@jgb-solutions/kit/products/effect'

await Effect.runPromise(
  copyProducts({
    icons: 'public/jgb-products',
    files: (list) => ({ 'src/jgb-products.json': { ...list, products: otherProducts(list.products, 'my-app') } }),
  }),
)
```

- It never fails a build. When the feed can't be read or is empty, or a file can't be written, the files from last time stay whole and a warning says why. A build that is killed can leave a `*.new` file behind: add that to `.gitignore`. It gives whether the files are new.
- `files` gets everything in the feed and gives the JSON files to write, by their path, with only what the app shows. To keep the ones from last time, such as when nothing would be left to show, it throws.
- Each product and app has an `iconFile` (`musivo.svg`), or null when there is no icon to show. An icon that can't be copied keeps the one from last time. An app without an icon of its own gets its website's.
- Icons come from jgb.solutions only, as SVG or PNG, up to 200 KiB each. An SVG that isn't a plain picture (a script, an animation) is refused, as a second guard: no such check is complete. So are Inkscape's own files: export those as plain SVG. `icon(bytes, file)` can change one before it is saved, such as a smaller PNG.
- The list keeps the feed's shape, so `parseProductsFeed`, `parseApps` and `parseCategoryNames` read a saved copy. They leave `iconFile` out: for that, import the JSON itself.

Needs `effect`, exactly 4.2.2 (an optional peer dependency).

### `@jgb-solutions/kit/products/native`: the "More from JGB Solutions" screen (Expo)

Top Facts' JGB screen, shared by every app.

**What the screen shows:**

- A hero with the logo and the intro.
- The other products, grouped by category.
- A "a product of JGB Solutions" credit.

**Opening a product:** a tap opens the app when it's installed (its scheme). Otherwise it opens the app's store page on this platform, then the website.

**States:** loading, an error with a Retry button, and the list.

**Look:** the app passes its colours (`ProductsTheme`, `productsDark` by default) and its words.

```tsx
import { JgbProductsScreen, productsDark, productsText } from '@jgb-solutions/kit/products/native'

export default function JgbScreen() {
  return (
    <JgbProductsScreen
      currentId="musivo" // hidden from the list
      theme={{ ...productsDark, colors: { ...productsDark.colors, accent: '#e11d48' } }}
      text={productsText(locale, 'Musivo')}
      renderIcon={(product, size) => <Image source={product.icon} style={{ width: size, height: size }} />} // expo-image draws the SVG icons
      openIcon={<Icon name="open" size={14} />}
    />
  )
}
```

**Building your own screen:**

- `useJgbProducts(currentId, { initial? })` returns `{ products, status, retry }`. It fetches once per session and shares the result between screens. Pass `initial` (a bundled snapshot) to show the list at once and refresh it in the background.
- `ProductsShowcase` draws the content without the scroll view, to put inside your own screen.
- `openProduct(product, { openWebsite })` opens one product. Pass `openWebsite` to use an in-app browser.

**Icons:** React Native's `Image` can't draw SVG, and most feed icons are SVG. Pass `renderIcon` (expo-image, or `SvgUri`). Without it, PNG icons show, and the product's initial stands in for the rest.

**Requirements:** `react`, `react-native` and `react-native-svg` (for the logo), all optional peer dependencies. The hero gradient uses `experimental_backgroundImage`, so it needs the New Architecture (RN 0.76+). About 8 kB gzipped, held by `check:size`.

**Adding it to an app:** add a "JGB" tab, or a side-menu row, with the sparkle icon. It opens a route that renders `JgbProductsScreen`.

### `@jgb-solutions/kit/tokens`: the design tokens (web and Expo)

One typed theme object per app is the source for both the website's CSS variables and the Expo app's colours. No imports: it runs in browsers, Workers, Bun and Hermes.

**Browsers:** the kit's stylesheets, themes included, need Chrome 111 or newer: they use `oklch()`, `color-mix()` and `:where()`. Older browsers, in TVs for example, skip those rules.

```ts
import { checkTheme, nativeTheme, themeCss, type Theme } from '@jgb-solutions/kit/tokens'

export const theme: Theme = {
  name: 'nightcast',
  radius: 12, // the one radius an app sets: buttons and inputs use it; chips, cards and sheets derive from it
  dark: { background: 'oklch(15% 0.008 285)', foreground: 'oklch(95% 0.004 285)', primary: 'oklch(56% 0.21 28)' /* … */ },
}
checkTheme(theme) // { errors: [], warnings: [] }: WCAG 2.2 AA, in every scheme the theme has
themeCss(theme) // the website's theme file
nativeTheme(theme, 'dark') // { colors: { background: '#0b0b0e', … }, radius, space, fontSize, … } for React Native
```

- **Colours** follow shadcn's names: a surface and its `-foreground` (`--background`, `--card`, `--primary`, `--muted`, `--accent`, `--destructive`, `--border`, `--input`, `--ring`, the `--sidebar-*` and `--chart-*` sets), plus `--primary-text` (brand-coloured text that passes on the page), `--success`, `--warning` and `--info`. Values are `oklch()` or hex. Popover, chart and sidebar colours are optional and fall back inside the same scheme.
- **Scales** are the same in every theme (`@jgb-solutions/kit/tokens.css`): `--font-size-*` and `--line-height-*` (12 px is the floor), `--space-*` on a 4 px step, `--control-sm|md|lg` (and `data-density="compact"`), `--hit-min` (44 px), `--duration-*` and `--easing-*` (durations drop to 1 ms with reduced motion). A theme adds `--radius` and what derives from it (`--radius-chip`, `--radius-control`, `--radius-card`, `--radius-sheet`, `--radius-pill`), `--elevation-1` to `-3`, `--font-body`, `--font-display`, `--font-code` and `--heading-weight`.
- **No name collides with Tailwind 4**, which owns `--color-*`, `--text-*`, `--radius-sm`…, `--font-sans`, `--shadow-*` and `--ease-*` on `:root`. `@jgb-solutions/kit/tokens/tailwind.css` maps the tokens into Tailwind (`bg-primary`, `text-muted-foreground`, `rounded-lg`, `font-heading`), and a test compiles it with Tailwind.
- **Light and dark:** a theme has a light set, a dark set or both. With both, light is on the root, dark under `data-theme="dark"` (or the `dark` class) and under the system's dark mode unless `data-theme="light"` is set. `color-scheme` is always set.
- **One theme per page.** A page loads the scales and exactly one theme for its root. `themeCss(theme, { scope })` puts a second theme on a part of the page: the admin theme ships scoped to `[data-kit-theme="admin"]`, so the admin keeps its look inside an app with another one.
- **The contrast check** (`checkTheme`) is what a theme passes before it ships: text 4.5:1, control borders and focus rings 3:1, and the status tints the stylesheet mixes. It warns when the brand looks like the danger colour (delete buttons stay outline) and when the brand is as pale as the page (filled buttons need an edge).
- **Shipped themes:** `neutralTheme` (`…/tokens/themes/neutral.css`) and `adminTheme` (`…/tokens/themes/admin.css`), each light and dark. The admin's light values are starting values until the reference measurements are in.

```css
/* the app's global stylesheet */
@import 'tailwindcss';
@import '@jgb-solutions/kit/tokens.css';
@import '@jgb-solutions/kit/tokens/tailwind.css';
@import '@jgb-solutions/kit/ui/core.css' layer(components);
@import './theme.css'; /* themeCss(theme), written by the app's build */
```

### `@jgb-solutions/kit/ui`: the core components (React 19)

Plain HTML elements with `data-slot`, `data-variant` and state attributes, styled by `@jgb-solutions/kit/ui/core.css` from the page's tokens. No behaviour library, no class strings and no runtime styles: each renders on the server as it will look, and an app bundles only the ones it imports (`bun run check:size`: a Button costs about 0.5 kB gzipped, all of them under 3 kB, the stylesheet under 5 kB). Names, parts and variants follow shadcn's.

- **Components:** `Button` (`primary`, `secondary`, `outline`, `ghost`, `link`, `destructive`, `destructive-solid`; `sm`, `md`, `lg`, `icon`, `icon-sm`; `busy`), `Badge`, `Chip` and `ChipCount`, `Card` and its parts (`CardHeader`, `CardTitle`, `CardDescription`, `CardAction`, `CardContent`, `CardFooter`, `CardLink`), `Avatar`, `Field` and its parts (`FieldLabel`, `FieldDescription`, `FieldError`, `FieldGroup`, `FieldSet`, `FieldLegend`), `Input`, `Textarea`, `Checkbox`, `Radio`, `Switch`, `NativeSelect`, `Alert` and its parts, `Empty` and its parts, `Skeleton`, `Spinner`, `Separator`, `Kbd`, `VisuallyHidden`.
- **Dialogs and drawers** are the browser's own `<dialog>`, opened as a modal: `Dialog`, `AlertDialog`, `ConfirmDialog` and `Drawer` (`side`: `bottom`, `top`, `start`, `end`), with `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogBody`, `DialogFooter`, `DialogClose` and `DrawerHandle`. The browser keeps focus inside, makes the page behind inert, and closes on Escape and on the phone's Back; the kit adds the exit animation in every browser, a press outside to close (`dismiss`: `any`, `escape`, `none`), focus back to the opening button (`finalFocus`, or `{...focusBackTo(button)}`), and the title and description wired to the dialog's name. `data-autofocus` on a field or button says where focus starts. No behaviour library and no inline styles: a confirm costs about 2 kB gzipped and opens with no loading step.

  ```tsx
  const [open, setOpen] = useState(false)
  <Button variant="destructive" onClick={() => setOpen(true)}>Delete</Button>
  <ConfirmDialog
    open={open}
    onOpenChange={setOpen}
    title="Delete this station?"
    description="This can't be undone."
    cancelLabel="Keep it"
    confirmLabel="Delete station"
    tone="destructive"
    onConfirm={deleteStation}
  />
  ```

  `ConfirmDialog` starts on Cancel, ignores a press outside, and stays open and busy while `onConfirm`'s promise runs; if it rejects, the dialog stays open. Its `tone="destructive"` is the one place for the solid red button (`--destructive-solid`, which a dark theme sets to a strong red). To know: where the browser has no `@starting-style` (Safari before 17.5) a dialog appears without its enter animation; in Safari the page behind can still scroll under a finger at the end of a sheet; a drawer closes by its buttons, Escape or a press outside, not by a swipe.

- **`render`** draws a component as another element, which keeps its own meaning: `<Button render={<a href="/docs" />}>`.
- **Styling.** Every rule sits inside `:where()`, so it weighs nothing: a class of yours always wins, and with Tailwind the stylesheet goes in the components layer so utilities win too. An app changes the look with its theme, with the component tokens (`--button-weight`, `--card-shadow`, `--card-border`, `--badge-radius`, `--chip-radius`, `--avatar-radius`, `--field-bg`) or by styling a slot in its own CSS (`[data-slot='button'] { … }`). `className` is for layout.
- **Accessibility.** Native controls, restyled: keyboard, forms and screen readers work as they always do. One 2 px focus ring everywhere. A `Field` wires its label, hint and error to its control on the server. On a touch screen every control is at least 44 px. `destructive` is an outline, so delete never looks like the main action, whatever the brand colour. Status is never colour alone.
- **Words** in the four languages every app ships: `uiTextEn`, `uiTextFr`, `uiTextEs`, `uiTextHt` (each its own export, so a page bundles one).
- **Content policy.** The stylesheet has no images and no inline styles: a strict Content-Security-Policy needs no exception for it.

#### Patterns for content sites

Parts a media or reference site is built from, in `kit/ui` like the rest (no behaviour library), with their own stylesheet so a page without them doesn't carry their rules:

```css
@import '@jgb-solutions/kit/ui/core.css' layer(components);
@import '@jgb-solutions/kit/ui/patterns.css' layer(components);
```

- **`Rail`**: a row that scrolls sideways. No scrollbar; two arrows at the top right on every screen size (compact on touch screens, with a 44 px touch area), each disabled at its end, both hidden while the whole row fits. Swiping, the trackpad and the keyboard still scroll it, and it stays a real list.

  ```tsx
  <Rail>
    <RailHeader>
      <RailHeading>
        <RailTitle>New this week</RailTitle>
      </RailHeading>
      <RailMore render={<a href="/new" />}>{text.seeAll}</RailMore>
      <RailArrows previous="Scroll new this week back" next="Scroll new this week on" />
    </RailHeader>
    <RailTrack>
      {items.map((item) => (
        <RailItem key={item.id}>…</RailItem>
      ))}
    </RailTrack>
  </Rail>
  ```

  `layout="inline"` puts a row of chips and its arrows on one line. `--rail-item-width` and `--rail-gap` size it.

- **`ShareButtons`**: WhatsApp, Facebook, X, Telegram, Pinterest (when the page has a picture), LinkedIn, email, copy link, then the phone's share sheet where the browser has one. Plain links that open in a new tab; no third-party script. Serve the icons once: import `@jgb-solutions/kit/ui/share-icons.svg` as a URL with your bundler and pass it as `sprite`. To colour one network, set `--share-tone` on `[data-slot='share-button'][data-network='…']` (check its contrast in both schemes).

  The email link is written between `<!--email_off-->` comments: Cloudflare's email obfuscation otherwise rewrites every `mailto:` link into one that works only after its script runs.

- **`Poster`**: a cover (`square`), an upright poster (`portrait`) or a still (`wide`). The box keeps its shape before the picture arrives, and shows the title's initials on a colour made from the title when there is none.

- **`AdSlot`**: the frame around one ad. It reserves the height (`banner`, `leaderboard`, `rectangle`, `fluid`, or `--ad-height`), so an ad never moves the page, and shows a `house` ad (one of your own products, a plain link) until the network marks its element as filled (`data-ad-status="filled"`, which AdSense sets). `enabled={false}` renders nothing and reserves nothing. `pickHouseAd(ads, path)` gives a page the same house ad every time. Needs `:has()` (every browser on our floor has it).

  Where slots go is the page's job: never before the first block of real content, and never before the third result of a search.

### `@jgb-solutions/kit/search`: the search box (Svelte 5, React 19)

```svelte
<script lang="ts">
  import { goto } from '$app/navigation'
  import { recentSearches, SEARCH_TEXT_EN } from '@jgb-solutions/kit/search'
  import { SearchBox } from '@jgb-solutions/kit/search/svelte'
  import '@jgb-solutions/kit/search.css' // on kit/tokens; or style the data-slot parts yourself

  const recent = recentSearches({ key: 'example:recent-searches', kinds: ['song', 'artist'] })
  async function load(query: string, signal: AbortSignal) {
    const response = await fetch(`/api/suggest?${new URLSearchParams({ q: query })}`, { signal })
    if (!response.ok) throw new Error(`suggest answered ${response.status}`)
    return readAnswer(await response.json()) // your check: { groups: [{ kind, rows }], extra? }
  }
</script>

<SearchBox
  {load}
  {recent}
  action="/search"
  searchHref={(query, kind) => `/search?${new URLSearchParams({ q: query, ...(kind ? { type: kind } : {}) })}`}
  rowHref={(item) => item.path}
  rowKey={(item) => item.id}
  go={goto}
  kinds={[{ kind: 'song', label: 'Songs' }, { kind: 'artist', label: 'Artists' }]}
  text={SEARCH_TEXT_EN}
  language="en"
>
  {#snippet row(item)}<b>{item.name}</b>{/snippet}
  {#snippet icon(kind)}<Icon name={kind} />{/snippet}
</SearchBox>
```

In React the same settings are props; a snippet is a function that returns elements, and `class`, `inputClass` and `iconClass` are `className`, `inputClassName` and `iconClassName`:

```tsx
import { SearchBox } from '@jgb-solutions/kit/search/react'

;<SearchBox
  load={load}
  recent={recent}
  action="/search"
  searchHref={(query, kind) => `/search?${new URLSearchParams({ q: query, ...(kind ? { type: kind } : {}) })}`}
  rowHref={(item) => item.path}
  rowKey={(item) => item.id}
  go={(href) => router.navigate({ href })}
  kinds={KINDS}
  text={SEARCH_TEXT_EN}
  row={(item) => <b>{item.name}</b>}
  icon={(kind) => <Icon name={kind} />}
/>
```

- **The answers stay yours.** `load` asks your own address, and must check what comes back. Let that address answer JSON only, cached at the edge by the query in lower case, with a limit per client address. Return the groups best first; the box shows them in that order and leaves empty ones out. Throw when it fails: the box says so, and Enter still searches. `keep: false` is for an answer not worth remembering.
- **Addresses:** `rowHref`, `searchHref` and `allHref` are followed as they are. Build them from an id or a slug. For a path from your data, check that it stays on your site: `new URL(path, location.origin).origin === location.origin`.
- **Read once:** whether there is an `onFollow`, a `startKind` or a `recent` is decided when the box is first drawn. A box in a header that stays between pages gets a `key` that changes with the page if it needs another answer.
- **Filters:** "All" and one per kind, by click, Alt+1 to 9, or the arrows once one has the focus. The choice goes to `searchHref`. With one kind or none, there are no filters and no headings. `startKind={() => 'song'}` is the filter an empty box starts with: the section the page is in.
- **Recent searches** never leave the browser. Each has a remove button, for a screen reader too, and Delete (or a Mac's delete key, in an empty box) removes the highlighted one. `key` is where the list is kept: use the name your site already has, and people keep theirs. It reads plain texts and `{ q, type }`.
- **On a results page**, pass `query` and `onFollow`: no suggestions, and your function is told what is typed.
- **Its words** come from `text`: `SEARCH_TEXT_EN`, `SEARCH_TEXT_FR` or `SEARCH_TEXT_ES` (`SEARCH_TEXT[language]` for a site in several), or your own.
- **A heavy row** (icons, badges) can load with the pop-up instead of the page: `prepare={async () => (Row = (await import('./Row.svelte')).default)}`, or in React `prepare={async () => { const { Row } = await import('./Row'); setRow(() => Row) }}`.
- **Headings:** a group is headed by its filter's `label`. `heading` gives it another one: a short "TV" on the filter, "TV channels" above the group.
- **Icons:** `icon` draws one for each kind: on its filter, above its group and on a recent search. `recentIcon` goes before "Recent searches", `allIcon` after "See all". All three are optional; give them `aria-hidden="true"`.
- **Its look:** `search`, `search-icon`, `search-input`, `search-panel`, `search-kinds`, `search-kind`, `search-list`, `search-heading`, `search-item`, `search-row`, `search-recent`, `search-foot`, `search-all`… are `data-slot` parts. `before` and `after` add your own lines around the suggestions.
- **Another framework:** `searchBox()` in `kit/search` holds the state and the keys; draw `state()` and call `type`, `key`, `pick`, `submit`.

### `@jgb-solutions/kit/update`: a tab left open gets the new version (SvelteKit, TanStack Router)

A tab opened before a deploy runs the old code with the new server's data, and can break on it. This loads the new version when nobody minds, and asks when somebody would.

|                                          | Nothing to interrupt                                  | Text in a form, or `busy()`                  |
| ---------------------------------------- | ----------------------------------------------------- | -------------------------------------------- |
| Back to the tab, with a new version out  | it loads at once                                      | the note                                     |
| A page change                            | that page loads in full                               | it opens as usual, with the note             |
| A page's data comes from a newer version | that page loads in full, before the old code draws it | it opens                                     |
| A server function is gone (TanStack)     | the page loads in full at once, and only once         | the note                                     |
| A page breaks                            | that page loads in full, once                         | the page before it comes back, with the note |

```ts
// lib/updates.ts
import { updates } from '@jgb-solutions/kit/update'

export const site = updates({ version: BUILD_ID, busy: () => player.playing })
```

**The version file:** `/version.json`, `{ "version": "<build id>" }`, written by the build next to the static files, with the id that is built into the code. An id is the same for everyone and says nothing private: a short commit hash. Serve it as a file, not from your code, with `cache-control: no-store`. SvelteKit writes its own: `url: '/_app/version.json'` and `version` from `$app/env`. Each look adds a new query to the address, so serve it whatever its query, and leave it out of a service worker's cache.

**SvelteKit:**

```svelte
<!-- +layout.svelte -->
<script lang="ts">
  import { afterNavigate, beforeNavigate, goto, onNavigate } from '$app/navigation'
  import { navigating, page, updated } from '$app/state'
  import { UPDATE_TEXT_EN } from '@jgb-solutions/kit/update'
  import { connectNavigation, UpdateNote } from '@jgb-solutions/kit/update/svelte'
  import '@jgb-solutions/kit/update.css' // on kit/tokens; or style the data-slot parts yourself

  connectNavigation(site, { beforeNavigate, onNavigate, afterNavigate, goto, navigating, updated })
</script>

<!-- With a player in this layout: the key. Without it, two pages that break in a row can leave a page drawn twice. -->
{#key page.url.pathname}{@render children()}{/key}
<UpdateNote updates={site} text={UPDATE_TEXT_EN} />
```

```ts
// hooks.client.ts
export const handleError = async ({ kind, error, event }) => {
  if (kind !== 'unknown' || (await pageBroke(site, event.url))) return
  reportError(error)
}
```

**TanStack Router:**

```tsx
// router.tsx
const router = createRouter({
  routeTree,
  // Without it, a page that breaks takes the root layout, and the player in it, down too.
  defaultErrorComponent: (props) => (
    <UpdateError updates={site}>
      <ErrorPage {...props} />
    </UpdateError>
  ),
})
connectRouter(router, site)

// start.ts: the data's version. Set `x-app-version` on the server functions' answers, and read it here.
createStart(() => ({ serverFns: { fetch: site.fetch } }))

// The root layout
<UpdateNote updates={site} text={UPDATE_TEXT_EN} warning={playing ? UPDATE_TEXT_EN.sound : undefined} />
```

- **A server function that is gone** ("Server function info not found", a 500) is noticed by `site.fetch`. Leave it out of your error reports: `if (!site.outdated(error)) reportError(error)`. It is false when a full load has changed nothing and no newer version is known: then it is an error like any other.
- **A page that refreshes its own data** (`router.invalidate()`, `invalidateAll()`) isn't a page change: the old code draws what comes. The next page change loads in full.
- **Code that is gone after a deploy:** both routers would load the page in full whatever plays. This holds them back while something would be interrupted: SvelteKit's `updated.check()` says false then.
- **Answers to a POST** are never held back.
- **Data from an older version,** which an edge can keep for hours after a deploy, is drawn as it is: a full load would only get it again. If the page breaks on it, it loads in full once.
- **Typed text** counts by itself, except in search boxes. Everything else that a full load would interrupt goes in `busy`, unsaved choices included. It is asked each time, so it can read a variable.
- **Never a loop:** one full load for each version in a tab, and one for each address whose page can't be drawn otherwise. This is kept in `sessionStorage`; where that is blocked, nothing loads by itself. No cookie.
- **The page that comes back** is drawn again: what was open or typed on it is gone, what the root layout holds (a player) goes on.
- **While a page loads in full,** for up to 20 seconds, the old code draws nothing and its router finishes nothing, so ads and page views that wait for the router count the new page once.
- **Its look:** `update`, `update-note`, `update-icon`, `update-text`, `update-button` and `update-close` are `data-slot` parts. `--update-bottom` is the height of what the site keeps at the bottom of the screen, such as a player.
- **Tabs already open** when a site first gets this don't have it yet.

### `@jgb-solutions/kit/theme`: light, dark or the device (Svelte 5, React 19)

Three buttons with icons. The choice is kept on the device; without one, the site follows the device.

```ts
// lib/theme.ts
import { siteTheme } from '@jgb-solutions/kit/theme'

export const theme = siteTheme({ key: 'my-site:theme' })
```

**In the page's `<head>`, before the stylesheets,** the script that applies the choice before the first paint. A page can then come from a cache, the same for everyone, and nothing flashes:

```tsx
// React
const head = <script dangerouslySetInnerHTML={{ __html: theme.script }} />
```

```ts
// SvelteKit, hooks.server.ts, with <script>%theme%</script> in app.html
export const handle = ({ event, resolve }) =>
  resolve(event, { transformPageChunk: ({ html }) => html.replace('%theme%', () => theme.script) })
```

It is the same for everyone. A Content-Security-Policy without `'unsafe-inline'` allows it by its hash, `'sha256-…'` of exactly `theme.script`: compute it in the build, because a new version of the kit can change the text.

**Where the buttons go:**

```tsx
import { THEME_TEXT } from '@jgb-solutions/kit/theme'
import { ThemeSwitch } from '@jgb-solutions/kit/theme/react' // or /svelte
import '@jgb-solutions/kit/theme.css' // on kit/tokens; or style the data-slot parts yourself

export const Colours = () => <ThemeSwitch theme={theme} text={THEME_TEXT[language]} />
```

**The site's CSS** reads `data-theme` on `<html>`, as `kit/tokens` does already. A site with colours of its own needs both rules, because the attribute is there only after a choice:

```css
:root[data-theme='dark'] {
  /* dark */
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) {
    /* the same */
  }
}
```

- **Set `color-scheme` in both,** so form fields and scrollbars follow.
- **Everything else that asks the device** has to follow too: Tailwind's `dark:` (`@custom-variant dark`), `<picture>` sources, scripts that call `matchMedia`. `theme.get()` and `theme.subscribe()` are for those scripts.
- **`<meta name="theme-color" media="(prefers-color-scheme: …)">`,** the colour of the browser's bar, follows the choice once the switch is on the page. Tags that a page change replaces ask the device again until the next choice: keep them the same on every page.
- **With cascade layers** (Tailwind), import the stylesheet into one, `@import '@jgb-solutions/kit/theme.css' layer(components)`, or your utilities can't change it.
- **Its look:** `theme-switch` and `theme-option` (with `data-option`) are `data-slot` parts. Style the raised button from `html[data-theme]`, not from `aria-pressed`: it is right before the site's code runs.
- **React:** the script changes `<html>` before React starts, so give `<html>` `suppressHydrationWarning`.

### `@jgb-solutions/kit/testing`: checks for an app's browser tests

Self-contained functions a test runner sends into the page, so every app holds the same line. No dependency.

```ts
import { adsAfterContent, checkTouchTargets } from '@jgb-solutions/kit/testing'

// At a phone size, on a touch device profile.
const report = await page.evaluate(checkTouchTargets, { within: 'header, main' })
expect(report.small).toEqual([]) // controls a finger can't reach (under 44 px each way)
expect(report.covered).toEqual([]) // buttons under a neighbour's touch area
expect(report.tiny).toEqual([]) // text under 12 px

expect(await page.evaluate(adsAfterContent, { before: 1 })).toEqual([])
```

A control counts by its box or by the touch area a `::before` / `::after` gives it. Links inside a sentence are left out.

### `@jgb-solutions/kit/images`: every image through wsrv.nl, at its display size

The owner's rule, in one line: every image goes through [wsrv.nl](https://wsrv.nl/docs/) at its display size, with a srcset of 1x and 2x, as WebP, lazy except the LCP image. No dependency, any runtime. An app never builds these addresses itself: the server (the oRPC procedure) calls `sizedImage` and returns the sized URLs.

```ts
import { sizedImage, wsrvUrl } from '@jgb-solutions/kit/images'

const image = sizedImage(photo, { width: 160, height: 240, align: 'top' }) // { src: 2x file, srcset: '<1x> 1x, <2x> 2x' } | null
// <img src={image.src} srcSet={image.srcset} width={160} height={240} loading="lazy" decoding="async" alt="" />
wsrvUrl(photo, { width: 96 }) // one file, or null when the source isn't a plain http(s) address
```

Options: `width`, `height` (CSS px, 1 to 4096), `fit` (`cover` with a height), `format` (`webp`), `quality` (75), `dpr`, `align`, `fallback` (`source` redirects to the original when wsrv.nl can't fetch it). Files are never enlarged. Only http(s) sources without credentials are accepted (anything else gives `null`), the source is URL-encoded, and an address that's already wsrv.nl's is never wrapped twice. `wsrvSrcSet` gives the srcset alone.

#### `kit/testing/images`: the oversized-image check (Playwright, in e2e only)

```ts
import { expectNoOversizedImages } from '@jgb-solutions/kit/testing/images'

test('no oversized images', async ({ page }) => {
  await page.goto('/')
  await expectNoOversizedImages(page) // at 1280 and 390 px; ignore: /badge\.png/ and maxRatio are optional
})
```

It scrolls the page so lazy images load, then fails listing each `<img>` whose file is wider than 2.5x the width it's shown at (SVGs and images that didn't load are left out). `findOversizedImages(page)` returns the list for the current viewport. `@playwright/test` is an optional peer, used for types only.

### `@jgb-solutions/kit/ui/overlays`: menus, popovers, tooltips (React 19, UI SDK)

What opens next to a button, on [UI SDK](https://ui-sdk.dev)'s behaviours (focus, dismissal, positioning, ARIA) and styled by `@jgb-solutions/kit/ui/overlays.css` from the same tokens: `Menu` (with `AnchoredMenu`), `Popover` and `Tooltip`, each with its parts. Needs `@ui-sdk/core` and `@ui-sdk/react` at the exact version in `peerDependencies` (optional peers: apps that don't import this module don't install them). Dialogs and drawers are not here: they are in `kit/ui`, on the browser's own `<dialog>`.

This is the only part of the design system that carries a behaviour library (about 70 kB gzipped for all three), so it stays out of an app's first load. Each menu or popover lives in its own file and opens through three helpers from `kit/ui`, which carry none of that code:

```tsx
// AccountMenu.tsx: loaded later
import { AnchoredMenu, MenuContent, MenuItem } from '@jgb-solutions/kit/ui/overlays'
import { focusBackTo, type OverlayProps } from '@jgb-solutions/kit/ui'

export default function AccountMenu({ open, onOpenChange, anchor }: OverlayProps) {
  return (
    <AnchoredMenu open={open} onOpenChange={onOpenChange} anchor={anchor ?? null} onAction={choose}>
      <MenuContent {...focusBackTo(anchor)} align="end">
        <MenuItem value="account">Your account</MenuItem>
        <MenuItem value="sign-out" destructive>
          Sign out
        </MenuItem>
      </MenuContent>
    </AnchoredMenu>
  )
}

// The page: in the first load
import { Button, LazyOverlay, lazyOverlay, useOverlay } from '@jgb-solutions/kit/ui'
const accountMenu = lazyOverlay(() => import('./AccountMenu'))

function AccountButton() {
  const menu = useOverlay(accountMenu, { popup: 'menu' }) // fetches the code when the browser is idle, or on hover, focus or touch
  return (
    <>
      <Button variant="secondary" {...menu.triggerProps} busy={menu.loading}>
        Account
      </Button>
      <LazyOverlay state={menu} />
    </>
  )
}
```

- The button is plain HTML from the first paint. Nothing of the menu renders, on the server or in the browser, until it is first opened. A failed download closes it and the next press tries again.
- A popover opens next to its button with `<PopoverContent {...anchoredTo(anchor)}>`; `useOverlay(menu, { popup: 'menu' })` also opens a menu with the arrow keys, its first item focused.
- A menu, popover or tooltip works inside a `Dialog`: it draws above it, and Escape closes it before the dialog.
- The page's global stylesheet starts with `@layer ui-sdk;`. Under a Content-Security-Policy, pages with a menu, popover or tooltip need `style-src-attr 'unsafe-inline'` and a `<meta property="csp-nonce" nonce="…">`: UI SDK positions popups with inline styles. The core components, dialogs and drawers included, need neither.

### `@jgb-solutions/kit/speed`: the clients for Speed (server-side)

Typed clients for Speed, the service that does heavy work (drawing images) for an app's server, one per feature, over gRPC-Web on `fetch` (Connect-ES 2, protobuf-es 2): Cloudflare Workers, Bun and Node. Needs `@connectrpc/connect`, `@connectrpc/connect-web`, `@bufbuild/protobuf` and `effect` (optional peers). For a server written with Effect: `kit/speed/effect` and `kit/speed/client/effect`. The first feature is social cards, the share images for pages without one of their own:

```ts
import { createSocialCardsClient } from '@jgb-solutions/kit/speed'

const cards = createSocialCardsClient({ url: env.SPEED_URL, token: env.SPEED_TOKEN }) // once per isolate or process
const image = await cards.getCardOr(
  { locale: 'en', page: { title: 'Animals', emoji: ['🐶', '🐱'] } },
  { url: 'https://example.com/share.png' },
)
// { url, width, height, fromSpeed }
```

- **Speed never breaks a page.** `getCardOr` (and every feature's `…Or` call, built on `withFallback`) never throws and never waits past the deadline (1.5 s, no retries): when Speed is slow, failing or not set up yet (no `SPEED_URL`), it returns the app's own image (the logo on the brand colour is the recommended share image) or a colour, sized to the format. A circuit breaker skips Speed for 30 s after 3 failures in 30 s. `onFallback(reason)` counts them: `timeout`, `error`, `breaker-open`, `not-configured`.
- The same input always gives the same URL: cache it (KV, the Cache API or SQLite), but a fallback (`fromSpeed: false`) for 60 s at most. Prerendered pages ask while they are built.
- `getCard` is the call without the failover: `{ url, width, height, contentType, created, key }`, or a `SpeedError` with a `code`.
- `SPEED_TOKEN` is the app's key: server-side only. Mobile apps never call Speed; they ask their site, through its oRPC procedures.

Speed's HTTP features (push notifications first) come from `@jgb-solutions/kit/speed/client` (needs `openapi-fetch` and `effect`), typed from Speed's OpenAPI spec, with the same failover: every call answers `{ ok: true, data }` or `{ ok: false, reason }`, never throws and never waits past its deadline:

```ts
import { createSpeedClient } from '@jgb-solutions/kit/speed/client'

const speed = createSpeedClient({ url: env.SPEED_URL, token: env.SPEED_TOKEN })
const sent = await speed.sendPush({ tokens, title: 'New episode', body: 'Listen now' })
```

More in [docs/speed.md](docs/speed.md): the failover, Workers and Bun, caching, the HTTP client, updating the API.

## What goes in, and what never goes in

**In:** generic plumbing that several apps need in the same shape, written once and tested: checking a signed token, parsing a header, a retry or rate-limit helper, a typed client for a public protocol. Every module:

- takes its settings from the caller (team names, audiences, URLs, limits);
- has full unit tests;
- has no side effects at import, and no dependency it doesn't need.

**Never in:**

- **Business logic:** how an app works, decides, charges or ranks. That stays in the app.
- **Secrets of any kind:** keys, tokens, passwords, signing material.
- **App and account identifiers:** Access team names and AUD tags, account or zone IDs, database or bucket names, app slugs.
- **Infrastructure details:** hosts, IP addresses, server names, internal URLs, deploy setup.
- **Personal data, or real addresses outside `example.com`.**

`bun run check:package` scans every file that would be published, before each publish and in CI. It fails on an Access team domain other than the examples, on a 32- or 64-character hex ID, on an address outside `example.com`, on any file besides `dist/`, the README, the changelog, the license and `package.json`, and on a module importing more than it may (`kit/access` jose and Effect; `kit/auth/redis` Effect; `kit/auth/rules`, `kit/auth/browser`, `kit/auth/cache`, `kit/auth/expo` and `kit/auth/bun` nothing). `bun run check:install` installs the packed package without the optional peers and checks that `kit/auth/rules` and `kit/auth/expo` load and type-check there, and `kit/access` with Effect alone.

## Developing

Bun only: `bun install`, `bun run test`, `bun run typecheck` (`bun check`), `bun run format` (`bun fmt`), `bun run build` (one ESM file per export, plus `.d.ts` types), `bun run check:package`, `bun run check:install`.

kit/admin: `bun run playground` (every component with sample data, http://127.0.0.1:4400), `bun run test:e2e` (axe in light and dark, phone width and behaviour, against the playground), `bun run screenshots`.

kit/tokens and kit/ui: the playground's `/ui` page shows every component in five themes (`?theme=`, `?scheme=`, `?long=1` for labels as long as translations run, `?view=themes` for all five side by side); `bun run check:size` holds the size budgets; `bun run screenshots:ui` takes the review screenshots. kit/ui/overlays: the playground's `/overlays` page opens each overlay the lazy way; `bun run screenshots:overlays`. Before working with UI SDK, read its official skill (`.claude/skills/ui-sdk`, restored with `bunx skills install`).

A new module goes in `src/<name>.ts` (or `src/<group>/<name>.ts`) with its test next to it. It gets its own subpath in `package.json`'s `exports` (`./<name>` pointing at `./dist/<name>.js` and `./dist/<name>.d.ts`), and its allowed imports in `IMPORTS` in `scripts/check-package.ts`. A library it needs is an optional peer dependency, unless every module needs it.

The showcase (`showcase/`): the public site that shows kit/tokens and kit/ui live, in every theme. It is a static site built from the playground's own specimens: `bun run build:showcase` renders each page to HTML with its SEO tags, writes `sitemap.xml`, `robots.txt`, `404.html` and a `_headers` file with the Content-Security-Policy into `showcase/dist`, and checks its size budget; `bun run showcase` builds and serves it as its host will (http://127.0.0.1:4402); `bun run screenshots:showcase` takes the review screenshots; `bun run showcase:og` redraws the share image (`showcase/public/og.png`) after the look changes. Settings come from the environment: `SHOWCASE_ORIGIN` (the site's address) and `CF_BEACON_TOKEN` (a Cloudflare Web Analytics token; without it no analytics script is added). Only invented theme names appear on it.

How the showcase is deployed: it is a Cloudflare Worker with static assets only (`showcase/wrangler.jsonc`), built and deployed by Cloudflare's Git integration (Workers Builds), not from this repository's workflows, so no Cloudflare token is stored here. It shows what is on npm, not what is on `main`: `.github/workflows/showcase.yml` moves the `showcase` branch to a release's tag when the release is published (or by hand, for any tag), and Cloudflare deploys that branch. Every other branch gets a preview address, built with the same commands and kept out of search engines (`robots.txt`, `X-Robots-Tag`) and out of the analytics. The build's settings in Cloudflare:

| Setting                              | Value                                                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Production branch                    | `showcase`                                                                                                         |
| Root directory                       | `/`                                                                                                                |
| Build command                        | `bun run build:showcase`                                                                                           |
| Deploy command                       | `bunx --bun wrangler@4.170.0 deploy --config showcase/wrangler.jsonc`                                              |
| Non-production branch deploy command | `bunx --bun wrangler@4.170.0 versions upload --config showcase/wrangler.jsonc`                                     |
| Variables                            | `CF_BEACON_TOKEN` (the Web Analytics site token; it is public, it sits in the page), `WRANGLER_SEND_METRICS=false` |

Bun's version comes from `packageManager` in `package.json`. Wrangler is pinned in the commands rather than installed here, so this package's own installs stay small; raise it by hand.

## Publishing

Every release from 0.1.1 on comes from GitHub, with provenance. GitHub Actions publishes (`.github/workflows/publish.yml`) when a GitHub release is published for the tag `vX.Y.Z` matching `package.json`'s version, after the run is approved in the `npm` environment. It uses npm's trusted publishing (OIDC): no npm token is stored anywhere, and npm attaches a provenance statement that links each version to the commit and workflow that built it (check it on the package's npm page, or with `npm audit signatures`). A stable version moves the `latest` tag; a prerelease (`1.2.0-beta.1`) goes to `next`.

0.1.0, the first version, was published by hand: npm only lets a trusted publisher be set up on a package that already exists. It has no provenance; its code is the same as 0.1.1's.

Versions follow semver. A breaking change to any module is a new major version.
