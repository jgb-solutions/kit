---
name: modern-web-guidance
description: Chrome's Modern Web Guidance, kept here as plain files. Read the matching guide before building or changing a component's HTML, CSS or browser-API use (dialog, popover, menu, tooltip, table, form control, animation, view transition), to learn the platform's current way and which browsers have it. No command-line tool; search the guides folder.
---

# Modern Web Guidance (a pinned copy, read-only)

The Chrome team's guides for building on the web platform today: 214 Markdown files in `guides/`, grouped by folder (`ui-components`, `ui-behaviors`, `ui-atoms`, `forms`, `css`, `html`, `js`, `accessibility`, `performance`, `security`, `visual-design` and a few more). Each guide ends with **"Fallback strategies"**: the exact browser versions that have the feature, and what to do without it. That section is the most useful part.

`NOTICE.md` says where the files come from and which commit. This file is this repository's, not Chrome's.

## How to use it

1. **Find the guide.** `INDEX.md` lists every guide with its title. Or search the folder: `grep -ril "light dismiss" .claude/skills/modern-web-guidance/guides/`.
2. **Read the whole guide**, the "Fallback strategies" section included. Read the area's general guide too when the change is large (`guides/html/html.md`, `guides/css/css.md`, `guides/forms/forms.md`, `guides/accessibility/accessibility.md`).
3. **Check it against the rules below** before writing code.
4. **Name the guides you read** in the pull request.

A guide points to another one like this: `(via npx -y modern-web-guidance@latest retrieve "<id>")`. That means: open `guides/<folder>/<id>.md` (`find .claude/skills/modern-web-guidance/guides -name "<id>.md"`). **Never run that command.**

## This package's rules win

A guide says how the platform does something. It does not decide what this package ships, or how.

- **No command-line tool, no `npx`.** This repository uses Bun only. Nothing in a guide is a reason to run a command or fetch a package.
- **No polyfill, no CDN import and no new dependency because a guide says so.** Several guides say a polyfill is mandatory below some browser version. Take the guide's "progressive enhancement" route instead: the component works without the feature and is better with it. If a feature can't degrade that way, stop and ask the maintainers.
- **The browser floor decides.** Proposed (2026-12-05, not yet confirmed by the maintainers): the last 2 major versions of Chrome, Edge, Firefox and Safari, plus Safari on iOS 17 and later. A feature every browser in the floor has is used freely. A newer one is used only as an enhancement.
- **Where behaviour comes from is already decided.** Core components are plain HTML elements, and dialogs, confirm dialogs and drawers are the browser's own `<dialog>` (`src/ui/dialog.tsx`, built from the `dialog` guides). What opens next to a button (menus, popovers, tooltips, selects) takes its behaviour from UI SDK (see the `ui-sdk` skill): anchor positioning and arrow-key menus are not in every browser of the floor yet. A guide that shows one of those with a native element is input for the maintainers, not a reason to switch.
- **The tokens beat a guide's numbers.** Touch targets are 44 px (the guides say 24 px). Colours, sizes, radii and durations come from `src/tokens`, never from a guide's example.
- **The stylesheet rules stay:** `data-slot` selectors inside `:where()`, tokens only, no raw colours, no `url()`, no `!important`. The guides' CSS examples follow none of these; rewrite them.
- **Adapt to React and to server rendering:** no `window` or `document` on the server; refs for `showModal()`; `useId()` for ids and anchor names.
- **"MANDATORY" in a guide** means "required if you use this pattern". It never means the pattern is required.
- **Accessibility rules in a guide are a floor, not a ceiling.** Ours is WCAG 2.2 AA; when a guide is stricter, follow the guide.

## Not for

Server code (`src/auth`, `src/access`), build scripts, CI, tests. And nothing in `guides/built-in-ai`, `guides/webmcp` or `guides/wasm`.

## Updating

Never edit `guides/`. They are replaced as a whole: read the diff between the two commits upstream, change the commit in `scripts/update-web-guidance.ts`, run it, review, commit.
