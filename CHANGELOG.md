# Changelog

All notable changes to `@jgb-solutions/kit`. Versions follow semver.

## 0.9.0-beta.43

- **New in `kit/auth`: `oneLookup(adapter, requestNow)`.** An app without the cookie cache asks its database who is signed in several times for one page. With this it asks once per request, and shares the answer inside that request only; a change made through Better Auth in the same request is asked about again.
  - **To adopt:** `database: oneLookup(drizzleAdapter(…), requestNow)`, in place of an app's own version. Apps that keep the cookie cache gain little.
- **README: the stylesheets need Chrome 111 or newer.** Nothing changed in them.
- **A Google that doesn't answer no longer keeps people waiting.** Better Auth calls Google without a time limit: for the tokens when someone comes back from Google, and for its keys when a phone app signs in. Each call now has ten seconds. Then the website goes back to the sign-in page with `?error=invalid_code`, as for any Google sign-in that failed, and a phone app gets `INVALID_TOKEN`. Nothing to adopt.

## 0.9.0-beta.42

- **`kit/update`: a tab on a server function that is gone gets the new version.** After a deploy, an open page can call a server function the new server no longer has; TanStack Start answers with a 500, "Server function info not found". `site.fetch` now takes it for a new version: the page loads in full at once, or the note shows while something plays or text is typed, and the next page loads in full. Once only: a page that is still the same after it isn't loaded again.
  - **To adopt:** nothing where `serverFns: { fetch: site.fetch }` is set. To keep these out of your error reports: `if (!site.outdated(error)) reportError(error)`.
- **`kit/update` works again on Chrome 87 and older** (older TVs): the selector for fields with text was a syntax error there.
- **Sessions without address and browser (0.9.0-beta.41), said better:** the preset empties both before the app's own `session.create.before` hook runs, so an app can still write a label of its own there.

## 0.9.0-beta.41

- **Sessions no longer keep the internet address and the browser they were made from.** Better Auth saves both with each session, and nothing in the kit shows them. `standardAuthOptions` now leaves them empty, by any way of signing in and whatever `databaseHooks` the app sets. Rate limits still read the address from the request.
  - **To adopt:** remove the app's own `session.create.before` hook that emptied them, if it has one. Sessions made before keep theirs until they end; to empty them at once, set both columns to null in the session table.
  - An app that shows people where they are signed in: `standardAuthOptions({ keepSessionOrigin: true })`, and its privacy page says so.

## 0.9.0-beta.40

- **New: `kit/log`, `forTheLog(error)`:** any error as text that may be written in a log: what went wrong, where and why. A failed query (Drizzle, SQLite, Postgres) is told by its SQL, code, table, column and constraint, a failed check by its places, and neither by what people gave the app. Fields hung on an error are never written, and an error that can't be read says only that. `safeError(error)` is the same for an error tracker.
- **New: `kit/orpc`,** two interceptors for an oRPC server. `logFaults()` writes unexpected errors with `forTheLog`. `withoutAnswer` is for an answer that fails its own `.output` check: the error says which procedure and which field, and no longer holds the answer. A record's own key is shown as `…`.
  - **To adopt:** `new RPCHandler(router, { interceptors: [logFaults()], clientInterceptors: [withoutAnswer] })` and `createRouterClient(router, { interceptors: [withoutAnswer] })`, in place of an `onError` that prints the error. An app's own version of either can go.
- **`kit/db`: a database's reason longer than 5,000 characters is left out.** Going through a very long one was slow.

## 0.9.0-beta.39

- **A username someone leaves is held before the new one is saved** (it was held right after). A server that stopped in the middle of a change left the old name free a minute later. Now at most a hold on the name they still have is left: it stops nobody but others, and counts as no change. A change that an app's own hook refuses is undone. Nothing to adopt, no new columns.
- **Several username changes of one person at the same moment no longer end in an error.** One of them could answer 500 (`UNIQUE constraint failed: usernameHold.username`) when the others made and removed the same hold in between. The hold is now made or taken over in one write, and asked again when another change was first. Nothing to adopt, no new columns.
- **New: `kit/db`, `withoutValues(db)`** for Drizzle on Cloudflare D1 and `bun:sqlite`. A failed query's error no longer repeats the values it was asked with, wherever it ends up. The SQL and the database's own reason stay, and so do `bun:sqlite`'s error class and codes.
  - **To adopt:** wrap the handle once, where it is made: `withoutValues(drizzle(env.DB, { schema }))`. On D1 the error is then `FailedQuery`, with D1's own as `cause`: code that looks for Drizzle's `DrizzleQueryError` or its `params` has to change.
  - It relies on how `drizzle-orm` 0.45 works inside, and throws when the handle is made if a new version works another way.
- **The kit's own log lines about a failed query** (rate limits, passkeys, Google's nonce) are text without its values too.

## 0.9.0-beta.38

- **A password can't end up in the page's address.** The account forms had no `method`, so one sent before the page's code was up (a quick press on a slow connection) went out as a GET, with the fields in the address, the browser's history and the logs. Every form of `kit/account` is now `method="post"`. Nothing to adopt.

## 0.9.0-beta.37

- **"An account already uses this address. Is it yours?" in phone apps too** (tracker #302). Google's native sheet ended in "sign in with your password first"; an app can now ask, as the website does. Same rules, limits and 10 minutes.
  - **To adopt, the server first:** `standardAuthOptions({ askAddressOwner: { phone: true } })`. It also opens `/google-address`, `/google-address/connect` and `/google-address/new` under `/api/auth`. With `true`, as before, they stay closed.
  - **Then the app** (`kit/auth/expo`): `signInWithGoogle(idToken, { nonce, askAddress: true })`. When the code is `ADDRESS_IN_USE`, `googleAddress()` gives the address, and the answers are `connectGoogleAddress({ password })`, `connectGoogleAddress({ passkeys })` and `newGoogleAddressAccount()`. Each signs the phone in.
  - `AddressInUse` in `kit/account/native` is the screen, in the app's theme and with the website's words.
  - App builds that don't ask, and sign-ins without a nonce, keep getting `ACCOUNT_NOT_LINKED`, whatever the server allows.

- **Phone sign-in (`kit/auth/expo`) says what really happened.**
  - A connection lost right after signing in or up no longer deletes the new session. The app gets `{ ok: true }` with a session that is `unverified`, and `restore()` finishes the sign-in. An app whose sign-in screen closes on `ok` handles `unverified` already.
  - A late answer about an earlier session signs nobody out, or back in. **To adopt:** give `handleUnauthorized(error, sent)` the headers the call was sent with.
  - Only a passkey sheet that was closed is `CANCELLED`; a call without a connection is `NETWORK`.
  - When the phone's secure storage refuses the token, the person is signed in until the app closes (`notSaved: true`). `signIn` threw.
  - Too many tries: the answer has `retryAfter` when the server says how long.
- **Sign-in and sign-up tell people what is wrong.**
  - A form that is refused before an account is made (a taken username, a short password, half an email address) counts as a try, not as a sign-up, so it no longer closes sign-up. For phone apps this needs `rateLimitStorage`.
  - `errorText(text, code, retryAfter)` says how many minutes to wait. An email address in use, or half of one, has words, and so has adding a passkey long after signing in. **To adopt** in French or Spanish: `moreErrors: ACCOUNT_ERROR_TEXT.fr` (or `.es`) in the account text.
  - A sign-up's name follows `displayNameProblem`, and its picture is kept only when it is Google's. Existing accounts don't change.
  - Back from Google, a page the browser kept in memory has its buttons again.
- **Admin lists:** `listUsers` finds people by username too, each once, with the right total. In `kit/admin/frame`, letters typed while a slow list loads stay in the field.
- **`createFetchSource`:** a failed search leaves no rows of the search before, so the error and Retry show.

## 0.9.0-beta.36

- **`kit/auth/redis`** runs on Effect inside, so an app that uses it installs `effect`. Same functions, names and answers.
  - Both functions wait two seconds at most for the store. One that didn't answer at all held every call.
  - `redisCounterStore` counts and sets the expiry in one step, with Bun's `RedisClient` and ioredis. An error between the two left a counter in Redis for good. Such a counter gets its expiry with its next attempt; those of past windows get none, and can be deleted by hand. The store's user must be allowed to run `EVAL`.
- **`kit/auth`:** when the counter store fails, the log has the error's name, code and message, and its cause's, no longer the error itself: a client may hang the failed command on it.

## 0.9.0-beta.35

- **`kit/products/effect`:** `copyProducts()` for build scripts: the products, the apps and their icons into the app's own files. When something fails, the copy from last time stays whole, and the build goes on. It replaces the script each app has of its own.
  - `readProductsFeed()` refuses a feed without a single product: it would empty a footer.
  - Its `fetch` option takes a test's own function without a cast.
- **`kit/products`:** `parseCategoryNames(json)` reads the categories' names in other languages; `fetchProductsFeed()` and `readProductsFeed()` give them as `categories`, so a `ProductsFeed` written by hand needs it too.

## 0.9.0-beta.34

- **`kit/update/svelte`:** Back pressed while the new version was on screen but its code was still loading changed the address and left the old page there. The right page now opens.

## 0.9.0-beta.33

- **`kit/auth`:** with a `bun:sqlite` database given to Better Auth directly and `usernameChanges` on, a new account without a username (every first Google sign-in, too) never got an answer, and neither did any request after it that needs the database. A connection pool could run out the same way. The preset now asks about held names in the sign-up's own transaction. Apps on `drizzleAdapter` without `transaction: true` weren't affected.

## 0.9.0-beta.32

- **`kit/auth`** runs on Effect inside. Same functions, endpoints, types and codes, nothing to change in an app.
  - People with the same name who sign up with Google at the same moment all get in, each with a username of their own. One got in, and the others got an error and had to try again. For this, a sign-up's transaction can run more than once: what an app's own `user.create.before` hook does has to be safe to repeat.
  - `counterRateLimit` waits two seconds for the counter store, then counts in memory. A store that didn't answer at all held every sign-in.

## 0.9.0-beta.31

- **`kit/auth/server`** runs on Effect inside. Same functions and codes, nothing to change in an app.
  - A refused `googleStartUrl`, `googleLinkUrl`, `connectGoogleAddress` or `newGoogleAddressAccount` now has the type `AuthResult`'s refusal has: `retryAfter` is optional.
  - When the app's own `headers()` or `auth()` throws an `APIError`, it is always thrown on. Some functions used to answer a code.

## 0.9.0-beta.30

- **`kit/auth`:** a live site no longer trusts pages on the visitor's own computer (`localhost`, `127.0.0.1`). `standardAuthOptions` trusts them only when the request itself came to a local address, so development and browser tests on `localhost` and `127.0.0.1` work as before, on any port. Nothing to set. Phone apps aren't touched: they send the site's origin, and what an app lists in `trustedOrigins` still counts. A local page that talks to a server under another name (the live site through a proxy, `host.docker.internal`) is now refused.

## 0.9.0-beta.29

- **`kit/auth`:** the question "An account already uses this address. Is it yours?" runs on Effect inside. Same endpoints, codes and rules.
  - "No" from two browsers at once, with a database error in one of them, could leave the first account's owner untold, or its old address closed. Not any more.
  - "Yes" ends the account's other sessions before it confirms the address. An error in between left them open.

## 0.9.0-beta.28

- **`kit/auth`:** the rules for a passkey that stands in for a forgotten password run on Effect inside. Same endpoints, codes and rules.
  - When a passkey sign-in can't be noted and is refused, its cookies are removed too. One of them said "signed in" for up to five minutes.
  - It is also refused when an app's own hook doesn't let the note be stored.

## 0.9.0-beta.27

- **`kit/auth` and `kit/auth/server` need `effect` 4.2.2** (an optional peer dependency): add it before you take this version. Username changes run on Effect inside. Same options, error codes and table. What changes:
  - The name someone leaves is held for them before it is free, and the one they take is claimed first. Before, somebody else could take a name in between, and of two people who wanted the same one the second got a server error. They now hear that it is taken.
  - A change that fails at the last moment keeps both names for a minute, and doesn't count as the month's change.
  - With `holdDays` shorter than `changeEveryDays`, the wait between changes is kept after the hold is over, unless somebody else takes that name.
  - A name an admin gives to somebody else stays held for the person who left it. When that somebody changes it again, there is no room to note the day, so their next change doesn't have to wait.
  - Changes that fail keep two wanted names at most from others, for a minute (names whose hold is over while its change still counts are not limited). Until then a third one answers that the username changed recently.
  - `changeEveryDays` is 36,500 at most.
- **`kit/speed`:** a cancelled call frees the circuit breaker's trial only when it is the trial.

## 0.9.0-beta.26

- **`kit/speed` and `kit/speed/client` run on Effect inside, and need `effect` 4.2.2** (an optional peer dependency): add it before you take this version. Same functions and types. What changes:
  - A trial call that the caller cancelled left the circuit breaker waiting for it, so Speed was never called again until the server restarted. The next call is now the trial. `CircuitBreaker` has a new `cancel()` for it.
  - Card input that is wrong no longer closes an open breaker: Speed never saw it.
  - Push answers without a job id, or with an empty one, count as failures every time, so three in a row open the breaker.
  - A cancelled call ends at once, also when the `fetch` it uses ignores the signal. A push cancelled that late may be queued all the same.
  - A call of the app's own that throws at once, or gives no promise, is a failed call and no longer an exception.
- **New, `kit/speed/effect` and `kit/speed/client/effect`:** the same calls for a server written with Effect, with a type for each kind of failure.

## 0.9.0-beta.25

- **`kit/access` runs on Effect inside, and needs `effect` 4.2.2** (an optional peer dependency): add it before you take this version. Its functions, types and answers are the same, with one correction: when the keys can't be read, whatever went wrong, the reason is now `keys-unavailable`. For some failures, such as an error page from Cloudflare, it was `invalid`, as if the token were wrong. Nobody gets in either way.
- **New, `kit/access/effect`:** the same check for a server written with Effect, with a type for each kind of failure.

## 0.9.0-beta.24

- **`kit/update`:** browsers without `AbortSignal.timeout` (Chrome before 103, Safari before 16, many TVs) change pages again. The look at the version file threw there, inside the page change. Those that have it see no difference.

## 0.9.0-beta.23

- **New, `kit/products/effect`: the products feed for apps and build scripts written with Effect.** `readProductsFeed()` checks the feed with the same code as `kit/products`, gives each failure its own type, and tries again when the network or the server fails for a moment. It needs `effect` 4.2.2, a new optional peer dependency; the other modules don't. `kit/products` works as before.

## 0.9.0-beta.22

- **`kit/update/react`:** a page change that loads the new version is one step in the history. It was two, so Back stayed on the same page once. `busy` now sees the address of the page being opened, so a site can let someone leave a game. A site whose `busy` only compares addresses should say busy once something is under way, not from the address alone.
- **`kit/update/react`:** a page that changes its own state or query as it opens (`history.replaceState`) opens once. It opened twice, which could lose the focus or start its loader again.
- **`kit/update/react`:** going back to the page on screen before another one opened stays there, also when that other one was about to load in full.
- **`kit/update`:** each look at the version file uses a new address, so a kept copy can't hide a deploy or a rollback. Serve the file whatever its query.

## 0.9.0-beta.21

- **New, `kit/theme`, `kit/theme/svelte` and `kit/theme/react`: light, dark, or the device's own setting.** Three buttons with icons, in English, French and Spanish. The choice is kept on the device, and a short script in the page's head applies it before the first paint, also on pages a cache keeps. A Content-Security-Policy can allow it by its hash.

## 0.9.0-beta.20

- **`kit/update/react`:** on a page the server drew (TanStack Start), the first page change counts too. It was taken for the first load, so right after a deploy it opened with the old code, and a page that broke then showed its error instead of going back.
- **`kit/update`:** data from an older build, which an edge can keep for hours after a deploy, no longer loads a page in full: the version file says first whether a newer one is out. A page that breaks on such data still loads in full, once.
- **`kit/update/react`:** `UpdateError` shows an error the server drew at once, also without JavaScript.

## 0.9.0-beta.19

- **`kit/update`, `kit/update/svelte` and `kit/update/react`: a tab left open gets the site's new version.** It looks for one when the tab comes back to the front, on page changes and every five minutes, at most once a minute. A new version loads when the person comes back to the tab, or with the next page change. If something would be interrupted (text in a form, a player, a game), a small note waits instead. English, French and Spanish.
  - A page that breaks because its data or its code is from another version loads in full, once. While something plays, the page before it comes back and the sound goes on.
  - For SvelteKit and TanStack Router. 2.6 kB compressed with React, 3 kB with Svelte, the note included.
- **`kit/search.css`:** an empty search field keeps no room for its X.

## 0.9.0-beta.18

A beta, published under npm's `next` tag; `latest` stays 0.8.1. Only `kit/search` changes. From before beta.16, read that version's changes first.

- **`kit/search/svelte` and `kit/search/react`, icons:** a recent search shows its kind's `icon`, as the filters and headings do. `recentIcon` and `allIcon`, both optional, go before "Recent searches" and after "See all". Without these two, both stay as they are.
- **`kit/search.css`:** the field's X has the text's colour instead of the browser's blue, and can be pressed anywhere in its square. High contrast mode keeps the browser's.

## 0.9.0-beta.17

A beta, published under npm's `next` tag; `latest` stays 0.8.1. Only `kit/search` changes. An app on an earlier version than beta.16 also gets that version's changes: read them first.

- **Fixed, `kit/search/svelte` and `kit/search/react`:** in Safari, a click on "Clear all" or "See all results" could close the pop-up before it counted. Safari gives a clicked button or link no focus, and the box took that for leaving it.
- **`kit/search/svelte` and `kit/search/react`, on a touch screen:** the keyboard goes away when a suggestion or the results open, and a tap beside the box closes the pop-up on an iPhone too.
- **`kit/search`, `heading`:** a kind's group can have another heading than its filter's label.

## 0.9.0-beta.16

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

**What an app gets depends on what it imports.** With `kit/search` alone, only the search part below changes: no check to make first. With `kit/auth` or `kit/account`, the sign-in part applies as soon as the version is taken: read its "Before upgrading an app" first.

### Search

- **`kit/search/react`: the search box for React 19** (tracker #198), the same as Svelte's: markup, `data-slot` parts, keys and words. 3.5 kB compressed in a page's first load without React, and 1.9 kB more for the pop-up, on first use.
- **`kit/search`, `startKind`:** the filter an empty box starts with, for a page inside one section.
- **`kit/search/svelte`:** with a screen reader on a phone, each recent search can be removed again, with a button of its own.
- **`kit/search`:** a Mac's delete key removes the recent search that the arrows highlighted, in an empty box.

### Sign-in and account

- **A forgotten password, when a passkey still opens the account** (tracker #289). For 5 minutes after signing in with a passkey, that session can set a new password or delete the account without the old password. On by default in `standardAuthOptions`; no new table.
  - It counts only when the device checked the person (fingerprint, face or PIN) and the passkey is at least 7 days old, or was added with the account.
  - It works for one new password; the account's other devices are signed out.
  - `authServer`: `recentPasskey()` (`{ recent: true }`, or `{ recent: false, code }`) and `newPassword({ newPassword })`; `deleteOwnAccount({})` works then too. Codes: `PASSKEY_CODES` in `kit/auth/rules`.
  - **To adopt on the website:** for an account with a passkey, give `AccountPage`'s `password` a `passkey: { recent, code, onUse, onNew }`, and its `danger` `{ mode: 'reauth', fresh: true, … }` while `recent`. Words in English, French and Spanish: `PASSKEY_PASSWORD_TEXT`, given as `AccountText`'s `passkeyPassword`. An app that opens only some of Better Auth's addresses has nothing to add: the page calls `authServer`.
- **Only the addresses the kit's sign-in uses are answered under `/api/auth`** (`src/auth/open-paths.ts`): the phone app's, passkeys, and Google's way back. The rest of the library is a 404 there; `auth.api` and `kit/auth/server` aren't touched. **To adopt:** an app whose pages, phone app or browser tests call another one lists it in `openPaths`.
  - **Before upgrading an app**, look for `/api/auth/` in its deploy checks, uptime checks, browser tests and pages. `/get-session` answers 404 now: a deploy check should ask for `/api/health` or the sign-in page instead, and a test can read the session through the app's own API. Change a deploy check first, so it can't roll back a good deploy.
  - **With a phone app:** on an emulator, with the build people have today, sign in with a password (and Google where it works), restart and still be signed in, sign out, delete the account.
- **Deleting an account always asks again**, in every app that uses `standardAuthOptions`: the password, a recent passkey, or, for an account without a password, a sign-in from the last 5 minutes. `/unlink-account`, in an app that opens it, asks for a sign-in from the last 5 minutes too.
- **Removing a passkey asks for a recent sign-in too**: from the last 5 minutes, and not with a passkey added in the last 7 days. `removePasskey()` answers `REAUTH_REQUIRED` otherwise, and `AccountPage` says what to do (`removeAgain` in `PASSKEY_PASSWORD_TEXT`). **To adopt:** an app with its own account page shows that message; one whose browser tests remove a passkey does it right after signing in.
- **The address question** (`askAddressOwner`): "yes" is refused with `GOOGLE_ALREADY_CONNECTED` when that account already has a Google account. "No" still works.

## 0.9.0-beta.15

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- **`kit/search` and `kit/search/svelte`: one search box for every site** (tracker #198). Suggestions as you type, grouped by kind with the best group first; filters by click or Alt+1 to 9; recent searches, kept in the browser only; arrows, Enter and Escape. A plain form without JavaScript. Words in English, French and Spanish; an app can pass its own.
  - `kit/search` is the logic, with no framework and no dependency. `kit/search/svelte` draws it (Svelte 5.40 or newer, a new optional peer). React comes next.
  - 3.8 kB compressed in a page's first load, and 2.6 kB more for the pop-up, on first use.
  - A screen reader says that Delete removes a recent search (`removeHint`).
  - `kit/search.css` is optional: the box is `data-slot` parts, which an app can style itself to keep its look.
- **`kit/admin/frame`: the admin look every app shares** (tracker #301), until now only inside this repository. The frame (top bar, sections in a column or a drawer, page header, toasts) and the list page (views, search, filters, sorting, bulk actions, pages, cards on a phone). It replaces the older components later; `kit/admin` is unchanged, so nothing breaks.
  - Styles: `kit/admin/frame.css` (the frame and its toasts) and `kit/admin/list.css`, on top of `kit/tokens.css`, `kit/tokens/themes/admin.css` and `kit/ui/core.css`.
  - They hang on `data-slot` attributes only, so an admin that isn't React can use the stylesheets with the same markup.
  - **To adopt:** an app that copied these styles deletes its copy and imports the two files.
  - **Its look:** a dark top bar in both schemes, 13 px text, flat white cards, the list's views inside its card, the back link on a line of its own. kit/ui's buttons, fields and menus take the bar's colours when they are on it.
  - `account` is the place for an app's own buttons (a theme switch, the person's name). `nav.links` holds ways out of the admin, and a badge can have a `badgeTone`.
  - Short messages at the bottom stand out in dark mode too: a lighter background and a visible border.
- **`kit/tokens/themes/admin.css`:** lighter `muted` and `accent` greys and a lighter dark sidebar, for that look.
- **Fixed, `kit/ui`:** radio buttons looked chosen while none of their group was.
- **`fetchProducts` and `fetchProductsFeed` work on Cloudflare Workers whatever the compatibility date.** They asked fetch for `redirect: 'error'`, which Workers refuse before 2026-12-22, so every call failed there. They now ask for `manual` and refuse a redirect themselves, as `kit/speed` does. Nothing changes on Bun, in browsers or in the mobile apps.

## 0.9.0-beta.14

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- **"An account already uses this address. Is it yours?"** (owner, 2026-12-22: "Yes, recommended"; tracker #290). When Google confirms an address that someone typed on an account without ever confirming it, the website can now ask, instead of refusing:
  - **Yes**, with that account's password or passkey: Google is connected, the address is confirmed, and its other devices are signed out.
  - **No**: a new account gets the address. The first keeps its username, password and everything in it, is told once, and its old address and password still open it for 30 days.
  - Nothing changes until they choose. The answer works once, in the browser that started it, for 10 minutes. A confirmed address is never moved. No new table: it uses Better Auth's `verification`.
  - **To adopt:** `standardAuthOptions({ askAddressOwner: true })`. On the sign-in page, when `authErrorCode(error)` is `ADDRESS_IN_USE`, call `authServer`'s `googleAddress()` and show `AddressInUsePanel`, with `connectGoogleAddress({ password })` and `newGoogleAddressAccount()`. On the account page, show `AddressRemovedNotice` when `addressNotice()` says so, then call `addressNoticeSeen()`. Without the option, the refusal stays as it was. Mobile apps (Google's native sheet) keep today's refusal.
- **Sign-up without an address**, for apps that send no email: `standardAuthOptions({ signUpEmail: 'none' })` and `SignUpPanel`'s `email="none"`. An address sent anyway is dropped. Accounts that already have one keep signing in with it.
- `RecoveryPanel`, right after sign-up: connect Google or add a passkey, or "Not now". An account with neither can't be recovered.
- `AuthUser.emailConfirmed`, and "Not confirmed" on the account page.
- `kit/auth/address-text` (new, no dependency): all these words in English, French and Spanish, for React and Svelte pages alike.
- **A new Google account's username is the person's name, joined** (owner, 2026-12-22: "It should be based on their name, characters added if it's not unique yet."). "Marie-Ève Côté" gives `marieevecote` (it was `marie.eve.cote`).
  - A number is added only when the name is taken: 2 digits first, then 3 or 4 (it was always 4). A name under 3 letters always gets one.
  - **No part of the email address is ever used.** Before, a name that gave too little fell back to the address's first part. Now it's the app's `usernameFallback` and a number (`member47`), also for a name that reads like a reserved word.
  - Letters like ø, ł and ß are spelled out ("Søren" gives `soren`, not `sren`).
  - Existing usernames don't change. Nothing to do in an app that uses `standardAuthOptions` but take the new version.
  - Changed for direct callers: `usernameFromName(name)` and `freeUsername(name, taken, fallback, reserved?)` no longer take the address, and `usernameCandidates` is now `numberedUsernames`.
- **`kit/images` and `kit/testing/images`: one image helper** (Control Center, tracker #172), upstreamed from Cinetta and OnAir. `wsrvUrl`, `wsrvSrcSet` and `sizedImage` build wsrv.nl addresses at display size (WebP, never enlarged, 1x and 2x), accepting only http(s) sources and never wrapping a wsrv.nl address twice. `expectNoOversizedImages` and `findOversizedImages` are the Playwright check that no loaded image is more than 2.5x wider than shown, at 1280 and 390 px. `@playwright/test` becomes an optional peer (types only).

## 0.9.0-beta.13

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- **`kit/i18n`: `switchTarget`, the language rule** (owner, 2026-12-06: "auto detect user's language and switch to that if it's available"; Control Center, 2026-12-13, tracker #78). It returns the language to move a page to, in the browser, or null to stay:
  - a prefixed address (/fr, /es) is always honoured, so a shared link opens in its language;
  - on an unprefixed address, a remembered choice wins, a visit from another page of the same site counts as a choice, and otherwise the browser's preferred language decides.

  It's on `defineLocales` too, bound to the project's languages. A remembered language the project doesn't offer counts as none. Musivo, Cinetta and Dojo each had their own copy of this rule. `suggestLocale` is unchanged.

## 0.9.0-beta.12

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- **`kit/products`: the feed's Apps section** (owner, 2026-12-12: "2 products categories for web and apps"). The feed now lists the websites in `products` and the mobile apps live in a store in an optional top-level `apps`, each linked to its website by `product`. `parseApps(feed)` reads it into typed `JgbStoreApp`s and never throws: an older feed without it gives `[]`, and a malformed entry or a repeated id is left out. Each app's `stores` is an ordered list of `{ store, url }` (owner: apps will be in more stores later), `store` one of `googlePlay`, `appStore`, `galaxyStore` or `amazonAppstore` (`JgbAppStore`); an unknown store, a repeated one or a URL outside that store's own app pages (`APP_STORE_PREFIXES`) is dropped, and an app left with no store is left out. `otherApps(apps, currentProductId)` hides the current product's app. `fetchProductsFeed()` returns `{ products, apps }` from one request; `fetchProducts()` and `parseProductsFeed()` are unchanged.

## 0.9.0-beta.11

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- **Changing a username** (owner, 2026-12-12: "I can't update my username. That should be doable. In all our apps."). `standardAuthOptions({ usernameChanges: { holdDays?, changeEveryDays? } })` turns it on, on Better Auth's own username endpoints: the live check is /is-username-available, the change /update-user with `username`. The kit adds:
  - the check answers signed-in people only, against listing usernames from outside;
  - rate limits: 30 checks a minute and 5 updates a minute (`RATE_LIMIT_RULES`, the same keys through `authServer`);
  - reserved names, compared by look-alike key ("Adm1n", "a.dmin"), are taken everywhere, sign-up and Google's automatic usernames included;
  - the username someone leaves stays theirs for 30 days: nobody else can take it, and they can take it back at any time;
  - one change in 30 days, with taking a held name back always allowed;
  - the display username is always the username, as typed.
- `authServer`: `checkUsername({ username })` (`free`, `taken`, `same` or `invalid` with its code), `changeUsername({ username })` and `usernameStatus()` (`nextChangeAt`). The `AuthApi` type gains `isUsernameAvailable`, `updateUser` and the optional `usernameChangeStatus`.
- `kit/auth/rules`: `usernameDraft(draft, current)` (the browser half of the live check), `usernameLookalike`, `isReservedUsername`, `RESERVED_USERNAMES` and `USERNAME_CHANGE_CODES`.
- **Safer for every app, even without `usernameChanges`:**
  - usernames are fixed after sign-up (USERNAME_IS_IMMUTABLE); before, /update-user could change one without any of the rules above;
  - reserved names are refused at sign-up;
  - a display username that isn't the username (in another case at most) is refused at sign-up and on update. Before, an account could sign up as "bob" and show as "admin".
- **To adopt:** add the `usernameHold` table (Better Auth's migrations, or your Drizzle schema with `id`, `username` unique, `user_id` → user with cascade, `changed_at`, `until`), then pass `usernameChanges: {}` and the app's `reservedUsernames` (its name). An app with its own username-change code (OnAir, Musivo) keeps it until it moves over: without `usernameChanges` the kit only refuses changes through /update-user, which those apps already refuse.

## 0.9.0-beta.10

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- `kit/speed/client` (new, server-side, any runtime): the typed client for Speed's HTTP API, generated from Speed's OpenAPI spec (`openapi/speed.json`, openapi-typescript) and sent with openapi-fetch (an optional peer, `>=0.17 <0.18`). `createSpeedClient({ url, token, access?, timeoutMs?, onFallback?, breaker?, fetch? })` gives `sendPush(push)` (queues a push to FCM device tokens) and `call((api, signal) => …)` for any typed endpoint. The same failover as kit/speed: a call never throws and never waits past its deadline (1.5 s, no retries), answers `{ ok: false, reason: 'not-configured' }` at once without `SPEED_URL` or `SPEED_TOKEN`, and goes through a circuit breaker that only 5xx, timeouts, network errors and malformed answers trip. Redirects are refused. `access` adds a Cloudflare Access service token's headers. About 4 kB gzipped, held by `check:size`.
- `kit/speed`: unchanged for apps; its settings checks moved to a shared module both clients use.

## 0.9.0-beta.9

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- `kit/products`: taglines in the screen's language. The feed's optional `taglines` map (`{ "fr": "…", "es": "…" }`) is parsed into `JgbProduct.taglines` (a malformed map or entry is left out; each text is capped at 160 characters), and `productTagline(product, locale)` picks the one for a language or its main one, with the English `tagline` as the fallback. `productsText(locale, app)` now carries `locale`, and `JgbProductsScreen`/`ProductsShowcase` show each card's tagline (and its screen-reader label) in it. Before, French and Spanish screens showed English taglines.
- Nothing to change in an app: the new fields are optional, and an older feed or a hand-built `ProductsText` shows the English taglines as before.

## 0.9.0-beta.8

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- `kit/i18n`: `defineLocales({ locales, defaultLocale })` for a project that serves only some of kit's languages, or puts another one first. It returns the path and negotiation helpers bound to that set (`LOCALES`, `DEFAULT_LOCALE`, `LOCALE_NAMES`, `isLocale`, `localeFromPath`, `stripLocale`, `defaultLocaleRedirect`, `localizedPath`, `alternates`, `negotiate`, `suggestLocale`) and a narrowed `Locale` type (`(typeof LOCALES)[number]`). A language left out has no pages: its prefix is an ordinary path in the default language, hreflang doesn't list it, negotiation never offers it, and a cookie holding it isn't a choice. The protocol-relative guard holds through kept and excluded prefixes alike. It throws on an empty list, a repeat, a language kit has no rules for, or a default outside the list.
- The top-level exports are unchanged: all four languages, English first. Nothing to do for a project that keeps them.
- **To know when adopting:** define the set once (for example `packages/core/src/locales.ts`) and import the helpers and the `Locale` type from there everywhere, not from `kit/i18n`, or a page could still route, link or offer a language the project dropped. Translators, plural rules and `kit/i18n/names` take the narrowed type as they are.

## 0.9.0-beta.7

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- `kit/products` (new, any runtime): the JGB Solutions products feed (`https://jgb.solutions/products.json`). `parseProductsFeed` checks it (https only, no system URL schemes, real store pages, unique ids, capped text), `fetchProducts` downloads it (no redirects, 256 kB at most, 8-second timeout that works on Hermes), `otherProducts` hides the current app, `byCategory` groups the rest, `productsText` gives the words in four languages and `jgbLogoSvg` the logo.
- `kit/products/native` (new): the "More from JGB Solutions" screen from Top Facts, for every Expo app: `JgbProductsScreen` (hero, products by category, credit), `ProductsShowcase` to place in your own screen, `useJgbProducts` (fetched once per session, with an optional bundled snapshot), and `openProduct` (the app when installed, else its store page, else the website). Colours and words come from the app. Needs `react-native-svg` for the logo; about 8 kB gzipped, held by `check:size`.

## 0.9.0-beta.6

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- `kit/shell/native` (new): the app shell for content apps in Expo, taken from OnAir's app: `HeaderTitle` and `HeaderActions` (search and the account button on the right), `SideDrawer` (a menu that slides in from the right, closed by Back, a tap outside or a swipe), and `SearchOverlay` (the search screen under the header: four equal chips, recent searches, results grouped by kind, then one kind's paged list). Plain JavaScript, so apps get it over the air; no routing or data-fetching dependency: the app passes its path, theme, icons, menu items and a `SearchSource` (`createFetchSource` builds one from two fetch functions). Strings in English, French, Spanish and Haitian Creole (`shellText`). Accessible: 44 px touch areas, screen-reader labels and announcements, less motion when asked. About 8 kB gzipped, held by `check:size`.

## 0.9.0-beta.5

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- `kit/i18n/names` (new): country, month and weekday names in English, French, Spanish and Haitian Creole from fixed tables, so the server, every browser and the Expo app write them the same way. Engines disagree on these: for `ht`, Bun and Safari print "M09", "Sun" and bare codes ("US"), Chrome uses the visitor's own language, and Hermes has no `Intl.DisplayNames`; a page whose server and browser word a name differently fails to hydrate (React #418).
  - `countryName(code, locale)`: 250 countries (ISO 3166-1 alpha-2, plus XK for Kosovo), any case; null for an unknown code, never the code itself. `countriesByName(locale)` lists them in each language's alphabetical order, worked out in advance. `isCountryCode`, `COUNTRY_CODES`, `CountryCode`.
  - `monthName(month, locale, width?)` (January = 0) and `weekdayName(day, locale, width?)` (Sunday = 0), `long` or `short`.
  - English, French and Spanish come from CLDR 49 (`bun run generate:names` rebuilds the tables); Creole from a hand-kept list (`src/i18n/names/ht.ts`), with English names for the countries it doesn't list, never French. Creole names are drafts still marked for a native speaker's review.
  - A separate entry, so pages that don't show these names don't carry the tables: about 6 kB gzipped, held by `check:size`.
- **To know when adopting:** replace `Intl.DisplayNames` for regions, and `Intl.DateTimeFormat` month and weekday names, with these wherever the text is rendered on the server and in the browser. Apps that kept their own Creole lists can drop them.

## 0.9.0-beta.4

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- `kit/speed`: social cards take an optional `address` on both templates (`emoji` and `page`): the page's address, host and path without a scheme (`example.com/fr/emoji/chien`), shown in the card's footer in place of the app's domain. It is part of the card's identity, so the same page always gets the same card. The proto copy is regenerated from Speed's (`EmojiCard.address = 5`, `PageCard.address = 4`).

## 0.9.0-beta.3

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- `kit/ui`: patterns for content sites, styled by the new `@jgb-solutions/kit/ui/patterns.css` (load it after `core.css`; a page without them, such as the admin, doesn't carry their rules):
  - `Rail` and its parts (`RailHeader`, `RailHeading`, `RailTitle`, `RailDescription`, `RailMore`, `RailArrows`, `RailTrack`, `RailItem`): a row that scrolls sideways with no scrollbar and its two arrows at the top right on every screen size, compact on touch screens with a 44 px touch area, each disabled at its end, both hidden while the whole row fits. `layout="inline"` puts a row of chips and its arrows on one line. Right-to-left pages work; people who ask for less motion get instant scrolling.
  - `ShareButtons` (with `shareLinks` and `shareEmailHref`): WhatsApp, Facebook, X, Telegram, Pinterest (when the page has a picture), LinkedIn, email, copy link, and the phone's share sheet (first on a phone, last on a wide screen). On a phone the buttons wrap into even rows, never one alone on a line. Plain links, no third-party script, icons from one cached file (`@jgb-solutions/kit/ui/share-icons.svg`). The email link is written between Cloudflare's `<!--email_off-->` comments, so its email obfuscation leaves it a working link without JavaScript.
  - `AdSlot` (with `pickHouseAd`): a reserved height, a label, and a house ad (the product's name, one line, an optional button, and its icon or initials large in a tall slot's corner) that shows until the ad network marks its element as filled (`data-ad-status="filled"`), by CSS alone, so a slot is never a blank box. `enabled={false}` renders nothing and reserves nothing.
- `kit/ui`: `Poster`, a cover, poster or logo that keeps its shape (`square`, `portrait`, `wide`) and shows the title's initials on a colour made from the title when there is no picture or it fails to load.
- **Breaking:** `UiText` gains five strings, `shareOn` (with `{network}`), `shareByEmail`, `copyLink`, `linkCopied` and `shareMore`. The four shipped languages have them; an app that builds its own `UiText` object must add the five or it no longer type-checks.
- **To know when adopting:** the patterns' rules are in `ui/patterns.css`, not in `core.css`: import both. Share buttons ship in one quiet style; a network's brand colour is the app's to set, through `--share-tone` on that button.
- `kit/testing` (new): checks an app's browser tests run inside the page, so every app holds the same line. `checkTouchTargets` (every control has a 44 px touch area, no neighbour's touch area covers a button, no text under 12 px) and `adsAfterContent` (an ad never comes before the first block of content, or before the third search result). No dependency: pass them to your test runner's `page.evaluate`.
- `kit/speed` (new): typed clients for the Speed service, one per feature, starting with social cards. `createSocialCardsClient({ url, token, timeoutMs?, onFallback? })` speaks gRPC-Web over `fetch` (Connect-ES 2.3, protobuf-es 2.17), so it runs on Workers, Bun and Node: one call, no retries, a 1.5 s deadline, no redirects followed. `getCardOr(input, fallback)` never throws and never waits past the deadline: when Speed is slow, failing or not set up yet, it returns the app's own image or a colour, sized to the format, with `fromSpeed: false`. A circuit breaker per client skips Speed for 30 s after 3 failures in 30 s. `withFallback`, `CircuitBreaker` and `colorImage` are shared by every feature client. `getCard` throws a `SpeedError` with typed codes. `@connectrpc/connect`, `@connectrpc/connect-web` and `@bufbuild/protobuf` are new optional peer dependencies, needed only by this module. About 35 kB gzipped with them bundled, held by `check:size`.

## 0.9.0-beta.2

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- **Security:** `localizedPath` and `stripLocale` (and `defaultLocaleRedirect`) no longer return protocol-relative paths. `/fr//evil.com`, `//evil.com` and the backslash forms (`/fr/\\evil.com`) used to come back as `//evil.com` or `/\\evil.com`, which browsers read as another site; every result now starts with exactly one `/`, with query and hash kept.

- **Breaking, within the 0.9.0 betas:** dialogs, confirm dialogs and drawers move from `kit/ui/overlays` (UI SDK) to `kit/ui`, on the browser's own `<dialog>`: `Dialog`, `AlertDialog`, `ConfirmDialog`, `Drawer`, with `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogBody`, `DialogFooter`, `DialogClose`, `DrawerHandle`. No behaviour library, no inline styles, no loading step: a confirm costs about 2 kB gzipped instead of 36 kB. What changes for code written against 0.9.0-beta.1: import them from `@jgb-solutions/kit/ui`; `Dialog`, `AlertDialog` and `Drawer` are the surface themselves (no `DialogContent`, `AlertDialogContent`, `DrawerContent`, no `…Trigger`); `OverlayHeader`, `OverlayBody`, `OverlayFooter` are `DialogHeader`, `DialogBody`, `DialogFooter`; one `DialogTitle`, `DialogDescription` and `DialogClose` for all three; `finalFocus` and `dismiss` go on the dialog; a drawer's `side` is `start`, `end`, `top` or `bottom`. Their styles are in `ui/core.css`. `kit/ui/overlays` keeps `Menu`, `Popover` and `Tooltip`.
- The overlay browser tests now also run in Firefox, in WebKit and at an iPhone's size in WebKit.

## 0.9.0-beta.1

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- `kit/ui/overlays` (new): `Dialog`, `AlertDialog`, `ConfirmDialog`, `Drawer`, `Menu`, `Popover` and `Tooltip` on UI SDK's behaviours, styled by `@jgb-solutions/kit/ui/overlays.css`. `@ui-sdk/core` and `@ui-sdk/react` are new optional peer dependencies, pinned to the exact version the kit is tested with, and needed only by this module.
- `kit/ui`: `lazyOverlay`, `useOverlay` and `LazyOverlay` keep an app's overlays (and UI SDK) out of its first load: the code arrives when the browser is idle or on hover, focus or touch of the button that opens it.
- `kit/tokens`: `destructiveSolid` and `destructiveSolidForeground` (`--destructive-solid`), the fill of the solid delete button. Optional: they fall back to `destructive`. The shipped dark themes set a strong red with white text, in place of the pale red a dark theme's `destructive` gives.

## 0.9.0-beta.0

A beta, published under npm's `next` tag; `latest` stays 0.8.1.

- `kit/tokens` (new): the design tokens every app, the admin and the Expo apps share. A typed `Theme` (light, dark or both; shadcn's colour names; one radius), `themeCss(theme, { scope })` for the website, `nativeTheme(theme, scheme)` for React Native, and `checkTheme(theme)`, the WCAG 2.2 AA contrast check. Stylesheets: `@jgb-solutions/kit/tokens.css` (the fixed scales), `…/tokens/themes/neutral.css` and `…/tokens/themes/admin.css` (the admin's theme, scoped to `[data-kit-theme="admin"]`, light and dark) and `…/tokens/tailwind.css` (the Tailwind 4 mapping). No imports.
- `kit/ui` (new): the design system's core components, as plain HTML elements styled by `@jgb-solutions/kit/ui/core.css` from the tokens: `Button`, `Badge`, `Chip`, `Card`, `Avatar`, `Field`, `Input`, `Textarea`, `Checkbox`, `Radio`, `Switch`, `NativeSelect`, `Alert`, `Empty`, `Skeleton`, `Spinner`, `Separator`, `Kbd`, `VisuallyHidden`, and the kit's words in English, French, Spanish and Haitian Creole. React alone; no behaviour library.
- `bun run check:size` (new, in CI): the size budgets of both modules.
- Nothing else changes yet. `kit/admin` and `kit/account` move onto these in later changes of 0.9.0.

## 0.8.1

The fixes from the 2026-12-05 design review of the 0.8.0 sign-in and account screens. No breaking changes.

- Danger is an outline in the error colour (solid on hover), never the brand's solid look, so on a red app "Delete my account" no longer reads as the main action. Web and Expo. Deleting still needs the password, or a fresh Google sign-in and a second press.
- One shape for every button: the Google button now takes `--jac-radius-button` too (12px by default; an app may choose pills with `radiusButton: '999px'`).
- Sign in: a wrong password shows its error right above the username field (`role="alert"`) and the focus goes back to the password. Google's and the passkey's errors stay at the top.
- Password fields have a show/hide button (web and Expo) and, on the web, a "Caps Lock is on." hint. New optional words in `AccountText.fields` (`showPassword`, `hidePassword`, `capsLock`), English when left out; `passwordWords(fields)` reads them.
- Sign in links to sign-up once: the reason notice drops its "New here?" link (the footer's "Create one" stays). `signIn.newHere` is optional and unused.
- A forgotten password is no dead end: the words now say a passkey signs you in, or the site's team sets a new password (`signIn.forgot`, `signUp.recovery`, `page.noPasskey`, `page.passkeysIntro`, `page.welcome`).
- Expo: the passkey block has a heading, "Delete account" has the danger style, and the switch link reads as a question in the muted colour with only its action in the accent colour.

## 0.8.0

- `kit/account` (new): the sign-in, sign-up and account pages every app shares, one layout chosen by the owner (2026-12-04), on CSS variables so each app changes only colours, fonts and radius. `SignInPanel`, `SignUpPanel`, `SignedInPanel`, `AccountPage` and its sections, `AccountRoot` and `accountTheme`, and the words in a typed `AccountText` (English: `accountTextEn`). Stylesheet: `@jgb-solutions/kit/account/styles.css`, scoped to `.jac-root`. Actions answer `kit/auth/server`'s `AuthResult`; deleting a Google-only account uses its `REAUTH_REQUIRED` window.
- `kit/account/native` (new): the same screen for Expo apps (`SignInOrUp`, `AccountProfile` and their pieces). `react-native` and `react-native-svg` are new optional peer dependencies, needed only by this module.
- Nothing else changes: no breaking changes from 0.7.0.

## 0.7.0

Security fixes from the 2026-12-04 audit. Breaking changes are marked; see "Upgrading" at the end of this section.

- **Breaking:** `authServer` takes a required `rateLimit: { storage }`, or `'off'` for E2E (it throws on a production server unless E2E=1). Better Auth limits only requests to its own routes, so direct `auth.api` calls from server functions were unthrottled. Each sign-in, sign-up, password change, first password, Google start or link and account deletion now counts per address under Better Auth's own keys (`<ip>|<path>`). Over the limit: `TOO_MANY_REQUESTS`.
- Password sign-in also counts per login, through /api/auth and direct calls alike: `accountSignInLimit(storage)`, a Better Auth hook that `standardAuthOptions` adds when rate limits are on (`ACCOUNT_SIGN_IN_RULE`, 30 in 15 minutes, keyed by a hash), so a new address per attempt doesn't reset it.
- **Breaking:** `AuthResult`'s failure has an optional `retryAfter`; code that rebuilds the type or matches it exactly must allow it.
- **Breaking:** `AuthInstance` (and so `authServer`'s `auth`) needs `options` as well as `api` (the Better Auth instance has both; a hand-made stub needs `options: {}`), and `AuthApi.getSession` must answer `session.createdAt`.
- **Breaking:** `deleteOwnAccount` for an account without a password no longer takes `confirmUsername` (a public username proved nothing). It needs a sign-in from the last `REAUTH_MINUTES` (5), else `REAUTH_REQUIRED`. `AUTH_SERVER_CODES.confirmUsername` becomes `reauthRequired`.
- **Breaking:** `MobileSession` has a new `{ status: 'unverified' }`. When the server can't be reached at launch, `restore()` sets it instead of `out` with the token still sent. New `handleUnauthorized(error)` forgets the token on any UNAUTHORIZED answer.
- **Breaking (trust):** the client's address comes from `ipAddressHeaders` (`cf-connecting-ip` by default), which only Cloudflare sets reliably. A server reachable without Cloudflare must list its own proxy's header, or every per-address limit can be dodged.
- `googleIdTokenNonce({ mode })` (new Better Auth plugin, added by `standardAuthOptions` when Google is on; `googleNonce: 'optional'` by default). POST /google/nonce issues a single-use nonce (5 minutes, never cached; expired ones are swept), and a Google ID-token sign-in or link spends it, so a stolen token can't be replayed. **Plan:** `'required'` becomes the default in 0.9.0 (planned for January 2027), once every app's mobile build sends a nonce; until then a token sent without one still skips the check. Apps can set `googleNonce: 'required'` sooner.
- Expo: `auth.googleNonce()` answers `{ ok: true, nonce }` or `{ ok: false, code }` (NONCE_UNAVAILABLE, NETWORK, TOO_MANY_REQUESTS…) for the app's error tracker. **Breaking:** `googleIdToken(module, webClientId, nonce)` passes the nonce to the native module's `signIn(serverClientId, nonce)`, so the module must accept and use it (Credential Manager's `setNonce`).
- `kit/auth/versions` (new, no imports): `AUTH_VERSIONS`, the better-auth, passkey and jose versions this release is tested with, and `authVersionProblems(dependencies)` for an app's CI check, so the auth set moves in every app together.
- `counterRateLimit` counts in memory while its store is down, instead of letting every attempt through. New `memoryRateLimit()`.
- `kit/auth/orpc`: `authMiddleware({ freshViewer })` makes `requireAdmin` re-read the session fresh, so a ban or a lost role counts at once. `withUser` marks any answer for a signed-in person `private, no-store`.
- `concurrencyLimit(limit, maxQueue)` refuses new tasks past `maxQueue` waiting; `argon2idHasher({ concurrency })` caps its queue at 100 per running hash.
- `createTranslator` reads own properties only, so `{constructor}` in a message or key never prints a built-in.

### Upgrading

From 0.4.x:

1. Pin `better-auth` and `@better-auth/passkey` to `AUTH_VERSIONS` (1.7.29).
2. Pass `rateLimit: { storage }` to `authServer`, the same store as `standardAuthOptions`' `rateLimitStorage` (`counterRateLimit(…)`, or `memoryRateLimit()` on one server); `'off'` only on the E2E server.
3. Check `ipAddressHeaders` names a header your proxy sets.
4. Deleting an account without a password: drop the username field; offer "sign in with Google again" on `REAUTH_REQUIRED`, then delete.
5. Mobile: handle `unverified` wherever the session status is switched on, call `handleUnauthorized` from the RPC client's error interceptor, fetch `googleNonce()` before Google's sheet, and update the native module's `signIn` to take the nonce.
6. Word the new codes: `TOO_MANY_REQUESTS`, `REAUTH_REQUIRED`, `INVALID_NONCE`, `NONCE_REQUIRED`.

From 0.3.x, also take 0.4.x's and 0.5.0's changes: move the app's own account code onto `kit/auth/server` (0.5.0) and `kit/auth/browser` (0.6.0), and its caching headers onto `kit/auth/cache`, then follow the steps above.

## 0.6.0

- `kit/auth/browser` (new, no dependencies):
  - `passkeyClient({ webauthn })`: passkey sign-in and adding a passkey against Better Auth's endpoints, with the app's `@simplewebauthn/browser` passed in. Answers are codes (`CANCELLED`, `NETWORK`, `INVALID_OPTIONS`, or Better Auth's own).
  - `createPendingAction<Kind>()`: what a signed-out visitor tapped, kept in this tab until sign-in.
  - `afterSignIn(next, done)` adds the `#done=` flash.
  - `readSignedInFlag(name)` reads the signed-in flag cookie.
- `kit/auth/expo`: `googleIdToken(module, webClientId)`, the ID token from the phone's Google account sheet (the app's native Credential Manager module). Errors are mapped to `CANCELLED`, `NO_GOOGLE_ACCOUNT`, `GOOGLE_UNAVAILABLE` or `GOOGLE_FAILED` (with a detail for the error tracker).

## 0.5.0

The account logic every app copied, now in the kit. Nothing existing changes.

- `kit/auth/server` (new): `authServer({ auth, headers, roleOf, canOpenAdmin })`. It covers sign-in by username or email (placeholder addresses refused), sign-up, sign-out, changing a password (other devices signed out), a first password, passkeys, sign-in methods, the Google start and link addresses (redirect checked), and deleting one's own account (password, or the typed username for accounts without one). Admin: the viewer (fresh, through `toAuthUser`, so a suspended admin is out), the user list (placeholder addresses hidden), roles, bans and password resets, never on the admin's own account. Answers are codes, never English. Also `authResult`, `AUTH_SERVER_CODES` and `temporaryPassword`.
- `kit/auth/cache` (new): `sessionCookieNames(prefix)`, `hasSession`, `privatePaths(paths)` (with the language folder), `PRIVATE_HEADERS`, `makePrivate` (drops CDN caching headers) and `authRouteHandler`.
- `kit/auth/redis` (new): `redisCounterStore` for `counterRateLimit`, plus `RATE_LIMIT_SCRIPT_FALLBACK` (`[1, 0, 0]`) and `evalWithFallback` for oRPC's Redis limiter (beta.53+ reads `[0, 0]` as refused).
- `kit/auth/rules`: `safeRedirect` and `isSafeRedirectPath` (control characters, backslashes and percent-encoded tricks refused), `usernameErrorCode`, `displayNameProblem` and `defineSignInReasons`.
- `kit/auth/bun`: `argon2idHasher({ concurrency })` caps the hashes that run at once; also `concurrencyLimit`.

## 0.4.4

- `@jgb-solutions/kit/i18n`: `createTranslator` no longer crashes where `Intl.PluralRules` is missing (Hermes on Android, so every Expo app on Android). It then picks plural forms with the new `cldrPluralCategory(locale, count)`, CLDR's rules for en, fr, es, ht, pt (and pt-PT) and ar, tested to give the same answers as `Intl.PluralRules`. Without `Intl.NumberFormat`, numbers print plainly.
- Haitian Creole now counts the French way (0 and 1 take `one`), with or without `Intl`. CLDR has no Creole plural data, so `Intl` answered `other` for every number and a catalog's `one` text was never shown.

## 0.4.3

- `@jgb-solutions/kit/i18n`: `defaultLocaleRedirect(path)` gives the unprefixed address for a path that spells out English (`/en/privacy?x=1` → `/privacy?x=1`, `/en` → `/`), for the site's 301; null for every other path.

## 0.4.2

- Dependency update: `jose` 6.2.18 to 6.2.19 (patch).

## 0.4.1

- `toAuthUser` adds `createdAt` (ISO 8601) when the session's user has it, for a "Member since" line on account screens. Better Auth sends a `Date` on the server and a string once serialized; both are accepted, and an invalid or missing value leaves `createdAt` out. `AuthUser.createdAt` is optional, so code that builds an `AuthUser` by hand keeps compiling.

## 0.4.0

- `@jgb-solutions/kit/i18n`: four languages (`en`, `fr`, `es`, `ht`) with one set of rules, for websites and Expo apps. No dependencies. Locale paths (English unprefixed; `/fr`, `/es`, `/ht`): `localeFromPath`, `stripLocale`, `localizedPath`, `alternates` (hreflang with x-default). Negotiation: `negotiate` (Accept-Language with q-values) and `suggestLocale` for a "view this page in X?" bar, with `LOCALE_COOKIE` remembering the choice (no automatic redirects). Messages: typed nested catalogs (`Catalog`, `defineCatalog`, `MessageKey`, `Params`), `createTranslator` with `{placeholders}`, plurals through `Intl.PluralRules`, fallback to English and then to the key, and `checkCatalog` for tests.

## 0.3.0

- `@jgb-solutions/kit/admin`: the admin panel kit, moved in from `@jgb-solutions/admin` 0.1.5 unchanged (the shell, data blocks with sortable columns and rows per page, forms, charts, the light/dark/system theme switch). Its stylesheet is `@jgb-solutions/kit/admin/styles.css`. To move: replace `@jgb-solutions/admin` with `@jgb-solutions/kit/admin` in imports (and `/styles.css`), then remove `@jgb-solutions/admin`.
- React and react-dom are optional peer dependencies: only `kit/admin` needs them. An app that imports `kit/access` or `kit/auth` bundles no admin or React code; `check:install` builds such an app and fails if it does.
- `sideEffects` lists CSS only, so bundlers drop any namespace an app doesn't import.

## 0.2.3

- `createMobileAuth({ randomId })` (`kit/auth/expo`): signing up without an email no longer needs a global `crypto`. React Native's Hermes has none, so `signUp` crashed there ("Property 'crypto' doesn't exist", found in the jgb-starter app template). Pass expo-crypto's `randomUUID`; it defaults to the runtime's `crypto.randomUUID` when present, and without either, `signUp` answers `NO_RANDOM_ID` instead of throwing. `placeholderEmail(randomId?)` takes the same function.

## 0.2.2

- Connecting Google while signed in (`/link-social`, `linkGoogle`) keeps every session of the account: the owner proved both sides, and signing their other devices out would be a bad surprise. A Google sign-in that joins a confirmed account still ends every session of that account. The hook tells them apart by who is signed in: a browser holding another account's session counts as a join. `afterAccountSaved(account, adapter, signedInUserId)` replaces 0.2.0's `keepSessionToken`, and `AccountAdapter` uses `findSession` instead of `listSessions` and `deleteSessions`.

## 0.2.1

- `standardAuthOptions({ passkeyOrigin: 'request' })`: passkeys checked against the request's own origin, which `trustedBaseUrl` limits to the site and local hosts, so the site, previews and any local port each work (the jgb-starter template's setup). The default, `'listed'`, keeps the fixed list (the site, `localOrigins`, the Android app).
- README: the server call is `auth.api.linkSocialAccount` (the endpoint is `/link-social`).
- `authSettings`: `E2E=1` is refused only on a production server that listens beyond this machine (`NODE_ENV=production` and `HOST` not a loopback address). 0.2.0 refused it whenever `NODE_ENV` was production, which also stopped E2E servers that run the production build on `127.0.0.1` (the jgb-starter Bun stack).

## 0.2.0

- `@jgb-solutions/kit/auth`: Better Auth set up the same way in every app. Pieces (`authSettings`, `trustedBaseUrl`, `passkeyOrigins`, `androidOrigin`, `assetLinks`, `RATE_LIMIT_RULES`, `counterRateLimit`, `googleProvider`, `CONFIRMED_ACCOUNT_LINKING`, `freeUsername`, `afterAccountSaved`, `pictureFromIdToken`, `signedInFlagHook`, `asPublicRequest`, `toAuthUser`) and the preset `standardAuthOptions`: username or email with a password, passkeys, Google that joins only confirmed accounts (connect Google from the account page otherwise), roles and the first admins (`ADMIN_EMAILS`, confirmed addresses only), Bearer sessions for the mobile app, rate limits, no email ever sent.
- `@jgb-solutions/kit/auth/bun`: `argon2idHasher()`, Bun's argon2id for passwords; `fallbackVerify` keeps older hashes (Better Auth's scrypt) working for an app moving over.
- `@jgb-solutions/kit/auth/orpc`: `authMiddleware` → `withUser`, `requireUser`, `requireAdmin` (with an optional extra check, such as Cloudflare Access).
- `@jgb-solutions/kit/auth/rules`: browser-safe rules (usernames, passwords, placeholder emails, `defineRoles`, `avatarSrc`, `avatarInitials`), and `authErrorCode` with `ACCOUNT_NOT_LINKED`, `GOOGLE_ALREADY_LINKED` and `GOOGLE_EMAIL_NOT_CONFIRMED`.
- `@jgb-solutions/kit/auth/expo`: `createMobileAuth`, the mobile app's session (secure storage, Bearer header), sign-in and sign-up, Google with an ID token (`signInWithGoogle`, `linkGoogle`), passkeys. No dependencies: the app passes in `expo-secure-store` and `react-native-passkeys`.
- `better-auth`, `@better-auth/passkey` and `@orpc/server` are optional peer dependencies: an app that only uses `kit/access` installs jose alone. `check:package` checks each module's imports, and `check:install` installs the package without the peers and checks `access`, `auth/rules` and `auth/expo` there.

## 0.1.1

- Published from GitHub Actions with npm trusted publishing and provenance: the first release built and published by CI. No code changes.
- The publish workflow sets the dist-tag explicitly: `latest` for stable versions, `next` for prereleases.

## 0.1.0

- `@jgb-solutions/kit/access`: Cloudflare Access's token, checked on the server (`verifyAccess`, `accessToken`, `accessTestKeys`, `accessTestProblems`). Published by hand, without provenance.
