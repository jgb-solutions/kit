# Kit's server logic on Effect: the plan

Decided by the owner on 2026-12-24: the logic of this package that has no interface moves to [Effect](https://effect.website), for the safest TypeScript we can write. This page is the plan. Each module gets its own small pull request.

## What moves, and what doesn't

The rule: code moves when it runs on servers only **and** waits, fails, retries or holds a secret.

| Module                                                   | Lines      | Runs on                                 | Plan                                                                         |
| -------------------------------------------------------- | ---------- | --------------------------------------- | ---------------------------------------------------------------------------- |
| `products/feed`: reading the feed                        | 60 of 349  | servers, build scripts, phones          | An Effect version in an entry of its own. Today's stays plain: phones use it |
| `products/feed`: checking the feed                       | 290 of 349 | the same                                | Plain, shared by both                                                        |
| `access`                                                 | 160        | servers                                 | Effect                                                                       |
| `speed/client`, `transport`, `fallback`                  | 547        | servers                                 | Effect                                                                       |
| `auth/redis`                                             | 54         | servers                                 | Effect                                                                       |
| `auth/usernames`                                         | 323        | servers                                 | Effect inside, still a Better Auth plugin                                    |
| `auth/recent-passkey`                                    | 295        | servers                                 | the same                                                                     |
| `auth/address-in-use`                                    | 436        | servers                                 | the same                                                                     |
| `auth/server`                                            | 632        | servers                                 | Effect, last: it uses the others                                             |
| `shell/source`                                           | 194        | **phones**: React hooks in React Native | **Plain**. It never runs on a server                                         |
| `theme`, `update`, `search`, `auth/browser`, `auth/expo` |            | browsers, phones                        | Plain, strictest TypeScript                                                  |
| `auth/rules`, `tokens`, texts, `i18n`, `images`          |            | everywhere                              | Plain: they only turn a value into another                                   |

`auth` itself (746 lines: settings, limits, the Google nonce) moves last.

## Two ways in

- **Today's entries keep their names, types and promises.** `kit/auth/server` still answers `{ ok: false, code }`. The old tests pass unchanged: that is the proof.
- **An Effect entry beside each:** `kit/products/effect`, `kit/access/effect`, `kit/speed/effect`, `kit/auth/effect`. Its functions return Effects with typed errors.

For the modules that run on servers only, the Effect version is the only implementation, and today's entry is a thin layer that runs it. Two copies of sign-in logic would drift apart.

That has a price: an app that uses `kit/auth/server` needs `effect` installed, even when it writes no Effect itself.

`effect` is an optional peer, pinned to exactly `4.2.2`, the way the other optional parts of this package are. As a peer, an app and the kit share one copy.

## What each module gets

- **Typed errors:** `Data.TaggedError` classes, one per thing that can go wrong. `Schema.TaggedError` only for an error that is sent or stored: it brings `Schema` with it. No `catch (error: unknown)` that guesses.
- **Time limits and retries** with `Effect.timeoutOrElse` and `Schedule`. A call that isn't retried today isn't retried after: Speed's push, for one, could be sent twice.
- **`Schema` for what comes from outside:** Speed's answers, sign-in keys, database rows, cookies.
- **`Redacted` for secrets:** tokens and keys can't be printed or logged by mistake.
- **Tests with `TestClock`:** no real waiting. It works in `bun test`, without another test runner.
- **fast-check rules** for usernames and sign-in. For example: a username held by someone is never given to someone else, whatever the order of changes.

## Checks that fail the build

1. **No Effect in a browser or on a phone** (`scripts/check-package.ts`). Every published file is searched for it. Only the server entries on a short list may import it, so a new one is refused until someone adds it on purpose. Its types show in the `…/effect` entries alone.
2. **No new `any`, cast or `!`** (`scripts/check-casts.ts`). Each file has a number that can only go down, and a module that has moved is at zero. A cast that can't be avoided keeps its place on the list, with its reason beside it.
3. The strict settings are on already: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`.

## What it costs (measured 2026-12-24, `effect` 4.2.2, minified and gzipped)

| Program                                   | Rolldown (Vite) | Bun's bundler |
| ----------------------------------------- | --------------- | ------------- |
| The smallest one                          | 8.0 KB          | 10.3 KB       |
| Errors, a time limit, retries, `Redacted` | 14.6 KB         | 15.8 KB       |
| The same with `Schema`                    | 23.9 KB         | **106.7 KB**  |

- On a Worker this is small. On a page it isn't: `kit/theme` is 1.3 KB. Hence check 1.
- Bun's bundler keeps far more of `Schema` than Vite does. A Worker or server built with Bun should be measured before it takes a module with `Schema`.

## Two traps to test

- **A cancelled call.** When an `AbortSignal` stops an Effect, its promise fails with a general "interrupted" error. Today's entries must keep giving the error they give now.
- **Better Auth's transactions** follow the request through `AsyncLocalStorage`. `src/auth/run.test.ts` shows that each request keeps its own through an Effect's waits and pauses on Bun, many at once. An app on Workers tests its sign-in with its upgrade.

## Order

Each pull request shows, before and after: speed, a Worker's size and start-up time, and the number of `any`, casts and `!`.

1. **The checks** above, and the counts of today. No module moves.
2. **`products/feed`**, first: the smallest, and an app on Effect can use it at once in its build script.
3. **`access`**: done in 0.9.0-beta.25. Without `Schema`: `jose` checks the token, and only two of its fields are read.
4. **`speed`**: done in 0.9.0-beta.26, both clients. Without `Schema`: Connect and the OpenAPI types read the answers, and the few fields used are checked.
5. **`auth/usernames`**: done in 0.9.0-beta.27, with fast-check rules, also for changes at the same moment on a slow database. Both names of a change are claimed before it starts. No entry of its own: it is a Better Auth plugin.
6. **`auth/recent-passkey`**: done in 0.9.0-beta.28, with a fast-check rule. No entry of its own either.
7. **`auth/address-in-use`**: done in 0.9.0-beta.29. No entry of its own either.
8. **`auth/server`**: done in 0.9.0-beta.31, with a fast-check rule. Same functions, types and codes.
9. **`auth`**: done in 0.9.0-beta.32. What only builds settings or reads text stays plain.
10. **`auth/redis`**: done in 0.9.0-beta.36. With it, the move is finished.

One beta per module, and each app takes it with its own pull request. Sign-in modules go to one app that isn't public yet first, then to the others one by one.

## What stays plain, and why

Looked through on 2026-12-24, file by file. Nothing here is waiting for its turn.

| Server code                                                            | Why it stays                                                                                                                       |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `auth/bun` (passwords, with a queue)                                   | Short and tested. A hash that is running can't be cancelled, and nothing is retried                                                |
| `auth/orpc`                                                            | A few checks inside oRPC's own middleware, whose errors are typed already. The waits are for the app's own session check           |
| `auth/versions`, `auth/address-text`, `auth/rules`                     | Lists, words and rules: nothing waits or fails                                                                                     |
| `db`                                                                   | It changes the errors of the app's own queries, whichever way they are asked                                                       |
| `log`, `orpc`                                                          | They read an error that is there already, for apps with Effect or without                                                          |
| `auth/cache`, `auth/open-paths`, `auth/site-origins`                   | They read or change a request or an answer. The one wait is for the app's own handler                                              |
| `speed`, `speed/client`, `social-cards`, `transport`, `speed/fallback` | The calls run on Effect already. This is the layer for apps without it, the settings, the errors' names and the breaker's counting |

Code for browsers and phones stays plain, always: `products/feed` (its server version is `products/effect`), `update`, `search`, `theme`, `shell`, `account`, `admin`, `ui`, `auth/browser` and `auth/expo`. Effect would weigh more than most of them.

## Decided on 2026-12-24

1. **Today's server entries (`auth/server`, `access`, `speed`) run on Effect too.** One implementation: sign-in logic exists once. Every app that uses them installs `effect`, and a Worker grows by about 15 to 24 KB. The other choice, two implementations, would mean making every sign-in fix twice.
2. **`auth` itself moves too**, after `auth/server`.
3. **`effect` stays at one exact version for every app.** If two apps ever need different ones, the work stops until that is decided.

Sources: Effect's own documentation (effect.website, and `AGENTS.md` and `ai-docs` in the package), and this repository's code.
