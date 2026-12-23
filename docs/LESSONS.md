# Lessons

What building the kit taught us, so that it isn't learned twice.

## Browsers

- **Safari gives a clicked button or link no focus, and CI doesn't show it.** On a Mac and an iPhone, a press on a `<button>` or an `<a href>` without its own `tabindex` leaves nothing focused. Something that closes when it loses the focus then closes on the press, before the click. Playwright's WebKit on Linux does give them the focus, so a green Safari run in CI says nothing here.
  - **Do:** call `preventDefault()` on `mousedown` for everything inside that isn't a field, so the focus stays where it is.
  - **Test:** press without letting go, and expect the field to keep the focus (`e2e/search.spec.ts`). That fails in every browser when the rule is broken.
  - **Prove it** in the iPhone Simulator, which runs Apple's WebKit.
- **On an iPhone, a tap beside a field leaves the focus in the field.** What closes on focus loss alone then stays open. Listen for the tap itself too: a `pointerup` outside, from a finger or a pen. Scrolling sends no `pointerup`, so it doesn't close it.
- **On a touch screen, let the focus go when another page opens** (`blur()` on the field). Otherwise the keyboard stays and covers the page.

## Sizes

- **If the search box grows again, load less of it at first** (an idea, not built). On every page an app now loads the keyboard, recent-search and answer logic (`src/search/box.ts`): 3.6 kB for React, 4.0 kB for Svelte. Only the pop-up waits for the first use. The recent searches and the answers could move there too. Letters typed before that code arrives must still be kept.
