# smart-marker v3 — bug-free base + first Pro feature

Branch: Phase A on `feat/smart-marker-v3-cleanup` (from `trunk` @ `f88b161`), pushed at
`0299589` and not merged yet. Phase B on `feat/smart-marker-v3-dead-link-scanner`, branched from the
Phase A tip `0299589` as D4 requires.
V3-01…V3-03 were merged into trunk by PR #8 (`3b21f2a`) from the now-merged
`feat/smart-marker-v3-pro`. V3-04 was merged into trunk by PR #9 (`f88b161`) from the now-merged
`feat/smart-marker-v3-base`.

## Objective

Fix the five defects that survived the v2 refactor, prove the fixes with behavioural tests, then add
the first Pro feature: a dead-link scanner.

## Defects

| # | Defect | Where |
| --- | --- | --- |
| 1 | `folderName` returns the bookmark's own title, not its folder | `src/shared/bookmarks.js` — **fixed**; duplicated copy in `src/background/service-worker.js` — deleted in V3-05 |
| 2 | Empty query returns `[]`; `fuse.getCollection()` does not exist in Fuse 7.0.0 | `src/shared/bookmarks.js` |
| 3 | `minMatchCharLength: 2` makes single-character queries always empty | `src/shared/bookmarks.js` |
| 4 | `bookmarksCache` is written and never read; README advertises a warm cache | `src/background/service-worker.js`, `README.md` |
| 5 | No `chrome.sidePanel` call, so the panel cannot be opened from the extension | manifest / UI |

Root cause: v2 verified with `node --check` (syntax only) and never loaded the extension in a browser.

## Scope

**In:** defects 1-5, test harness, dedup of popup/sidepanel rendering, removal of dead CSS and the
dead message handler, accessibility pass, dead-link scanner behind a license gate, honest
README/listing.

**Out:** backup/restore and cross-browser migration (D1 resolved: later slice), dark mode, keyboard
shortcuts, Firefox, sync, bundler, TypeScript.

## Constraints

- MV3, vanilla ES modules, no build. `package.json` exists only to run `node --test`; no runtime deps.
- No new required permissions. Host access via `optional_host_permissions` +
  `chrome.permissions.request()`, requested on scan and revoked after.
- Pro code ships inside the package and is unlocked by a flag (MV3 forbids remote code).
- Never auto-delete a bookmark: every destructive action is proposed and explicitly confirmed.
- The extension must stay fully functional for users who never pay.

## Authorized scope

Fix the defects and add the dead-link Pro feature in this repository, on this branch, with work-unit
commits. Push, pull request and merge remain the user's decisions.

## Acceptance criteria

- Search, empty query and single-character queries all return correct results.
- Folder badge and tooltip show the containing folder, never the bookmark's own title.
- No write-only cache remains, and the README stops advertising one.
- The side panel is reachable from the extension UI.
- `node --test` passes and would fail if defects 1-3 were reintroduced.
- The extension is loaded in Chrome and the acceptance paths are exercised by a human at least once.
- A scan classifies links into dead / unverifiable / ok and deletes nothing automatically.

## Checks

`node --test` for pure logic. Manual load of the unpacked extension in Chrome for UI, permissions and
messaging.

## TDD

On. Source: proposed for this slice (no prior project configuration; v2 placed automated tests out of
scope, which is what let the defects through). Runner: `node --test`, Node v24.18.0, zero
dependencies. RED before GREEN for logic; UI-only changes verified manually.

## Delivery

`ask-on-risk`. Phase A (V3-01…V3-07) and Phase B (V3-08…V3-12) are the natural PR slice boundary.
Chain strategy decided before the first PR is opened (D4).

Running count on `feat/smart-marker-v3-cleanup` after V3-06 (`0fa72b7`): 219 insertions + 315
deletions = 534 authored changed lines against trunk @ `f88b161`, 467 of them outside the task
document. That is over the ~400 delivery budget, so the strategy applies: `ask-on-risk` with the
chain strategy already cached (D4, `stacked-to-main`), so no new question is required. Slice
boundary: **PR A holds `6582b3e`, `0fa72b7` and V3-07**, and merges to trunk. Phase B branches off
Phase A and merges to trunk afterwards.

## Route

Every multi-file task goes to one bounded writer; the parent re-runs the verification commands and
reads the diff before committing.

## Tasks

- [x] **V3-01** — Test harness: `package.json` with `node --test`, `tests/`, no runtime dependencies.
- [x] **V3-02** — Fix `flattenBookmarks` folder path in `src/shared/bookmarks.js`. RED first.
- [x] **V3-03** — Fix empty-query behaviour and single-character queries. RED first. Tests must
      exercise the real vendored Fuse, not a fake.
- [x] **V3-04** — Side panel reachable from the popup (`chrome.sidePanel.open()`), popup stays the
      default action click. Also removed the early return that left the popup input dead when the
      user has no bookmarks.
- [x] **V3-05** — Delete the write-only cache, its duplicated `flattenBookmarks`, and the dead
      `ERROR` handler; correct the README.
- [x] **V3-06** — Extract the duplicated `displayResults` into a shared renderer; delete dead tag CSS.
      Also delete the side panel `results-header` row (Title / URL / Folder / Tags): it labels a table
      that does not exist — rows are stacked cards — and its Tags column is never rendered. Popup and
      side panel then look identical.
- [x] **V3-07** — Accessibility: focusable rows, keyboard activation, labels, visible focus ring.
- [x] **V3-08** — Pro gate module with a single `isPro()` interface; provider wiring deferred.
- [x] **V3-09** — Dead-link scanner engine as pure logic: classification, concurrency limit, per-host
      politeness, timeout. RED first.
- [x] **V3-10** — Optional host permissions: request on scan, revoke after.
- [ ] **V3-11** — Scan UI in the side panel: progress, three buckets, explicit confirmation.
- [ ] **V3-12** — README and store listing: free vs Pro stated plainly, seller named, terms linked.

## Open decisions

- **D2 — License mechanism.** ExtensionPay, Paddle/Polar/Dodo with license keys, or Stripe plus a
  small server. Chrome Web Store payments are gone since 2021-02-01. *Blocks V3-08 wiring only.*
- **D3 — Price model.** Recommendation: one-time purchase, not subscription.
- **D4 — Chain strategy.** **RESOLVED 2026-12-10: `stacked-to-main`.** Phase A merges to trunk first;
  Phase B branches off Phase A and merges to trunk afterwards.

## Progress

- V3-01, V3-02 (`16c3b91`) and V3-03 (`94972a4`) merged into trunk by PR #8 (`3b21f2a`).
- V3-04 complete on `feat/smart-marker-v3-base`. Delegated writer; the parent read the diff, moved
  the styles into `popup.css`, and re-ran the verification commands before committing.
- V3-04 pushed and merged into trunk by PR #9 (`f88b161`). Phase A continues on
  `feat/smart-marker-v3-cleanup`, branched from trunk @ `f88b161`.
- Decision 2026-12-11: the side panel `results-header` row is removed as part of V3-06, together
  with the dead tag CSS. Not a separate task.
- Baseline on `feat/smart-marker-v3-cleanup`: `node --test` 26 pass, 0 fail.
- V3-05 complete on `feat/smart-marker-v3-cleanup`. Delegated writer; the parent read the whole
  diff and re-ran the verification commands before committing. `src/background/service-worker.js`
  went from 84 lines to 12: only the `onInstalled` logging listener remains.
- V3-05 README: the warm-cache claim is gone, the tech list and the project tree no longer mention
  caching, and the `storage` permission is now described truthfully as declared but unused.
- V3-06 complete on `feat/smart-marker-v3-cleanup`. Delegated writer; the parent read the whole
  diff and re-ran the verification commands before committing. New `src/shared/results.js` exports
  `renderResults(bookmarks, container, { hasBookmarks, emptyStateTips })`; the popup and the side
  panel each lost their own copy of `displayResults`.
- V3-06 decisions taken by the writer and accepted by the parent: the URL fallback is unified to
  `No URL` (unreachable in practice, `flattenBookmarks` only keeps nodes with a `url`); the two
  empty states stay distinct through `hasBookmarks`, so the side panel now distinguishes "no
  bookmarks at all" from "this search returned nothing" like the popup already did.
- V3-06 behaviour change: with zero bookmarks, typing a query in the popup now shows "No bookmarks
  found" instead of "No results found". Correct side of the distinction.
- V3-06 dead CSS: the `results-header` row and the tag rules were removed from `sidepanel.html`,
  `sidepanel.css` **and** `popup.css` (they were dead in the popup too).
- V3-07 complete on `feat/smart-marker-v3-cleanup`. Delegated writer; the parent read the whole
  diff, corrected two things and re-ran the verification commands before committing.
- V3-07 writer decisions accepted: each row is a native `<button type="button">`, so Tab focus and
  Enter/Space activation come from the browser and no key handler exists that could double-fire;
  both search inputs and both search buttons got `aria-label="Search bookmarks"`; the results
  container keeps a persistent `role="status"` node announcing `N results`, created once because a
  live region destroyed and recreated on every search is not reliably announced.
- V3-07 parent corrections: (1) the writer claimed a `<button>` may contain flow content — it may
  not, its content model is phrasing content, so the three inner `<div>`s became `<span>`s and both
  stylesheets now give them the block layout the divs had; (2) the search inputs kept
  `outline: none` on `:focus` with only a border-colour change, which is a weak focus indicator, so
  both got an explicit `:focus-visible` ring; `.results` got `position: relative` so the visually
  hidden status node is anchored to the results box.
- V3-07 follow-up left open: no focus ring was added to the search buttons or to the side panel
  button. They keep the browser default ring, so they are not broken, but they are not on the
  project palette either.
- Phase B started on `feat/smart-marker-v3-dead-link-scanner`, branched from the Phase A tip
  `0299589` (Phase A is pushed but not merged).
- V3-08 complete. New `src/shared/pro.js` exports exactly one function, `isPro(readFlag =
  readFlagFromChromeStorage)`. Production calls `await isPro()`; the optional parameter exists only
  so the module is testable without a `chrome` global and does not widen the contract for callers.
  The flag key `'pro'` and the storage reader are module-private. Nothing imports `isPro` yet.
- V3-08 gate semantics: only the literal boolean `true` unlocks Pro. Absent key, `false`, any
  non-boolean value, a rejecting reader, a reader that throws synchronously, a non-function reader
  and a missing `chrome` global all resolve to `false` and none of them throws.
- V3-09 complete. New `src/shared/scanner.js` exports `classifyStatus(status)`, `scanBookmarks(bookmarks, options)`
  and the three defaults `DEFAULT_CONCURRENCY` (6), `DEFAULT_HOST_DELAY_MS` (250) and
  `DEFAULT_TIMEOUT_MS` (10000). `fetchImpl`, `sleep` and `timers` are injected, so the module
  imports nothing from `chrome`, touches no DOM and never calls a global `fetch`.
- V3-09 classification: `ok` for 2xx/3xx, `dead` for 404 and 410 only, `unverifiable` for everything
  else. `HEAD` first, one `GET` retry on 400, 405 and 501 and on nothing else. Every result carries
  `bucket`, `reason`, `status`, `method` and `attempts`, so a retry is visible to the UI.
- V3-09 politeness: a global pool of `concurrency` workers plus one in-flight request per host with
  `hostDelayMs` between consecutive requests to that host. Progress goes through
  `onProgress({ completed, total, result })`, fired once per item in completion order; results come
  back in input order.
- V3-09 scope discipline: the engine only classifies. No deletion, no storage write, no mutation of
  the input, no `chrome.permissions` call and no manifest change.
- V3-10 complete. `manifest.json` gained exactly one line: `"optional_host_permissions":
  ["http://*/*", "https://*/*"]`. The required `permissions` array is unchanged and holds no host
  pattern.
- V3-10 module: `src/shared/scan-permissions.js` exports `SCAN_HOST_ORIGINS` (frozen, so no caller
  can widen the requested access) and `withScanHostPermissions(runScan, permissionsApi =
  chromePermissions())`. The caller hands over the scan callback and never requests or revokes
  anything itself: the helper requests, runs the callback only when host access was granted, and
  revokes in a `finally`. It never rejects; it resolves `{ granted, revoked, reason, result, error }`
  with `reason` one of `scan-completed`, `scan-failed`, `denied`, `request-failed`, `api-unavailable`,
  `invalid-callback`.
- V3-10 user gesture: `chrome.permissions.request()` only works inside a user gesture and the
  gesture does not survive an `await`, so the helper issues `request()` synchronously as its first
  API call. That is also why there is no `permissions.contains()` pre-check: it would have to be
  awaited before `request()` and would drop the gesture. Chrome resolves `request()` with `true` and
  prompts only "if necessary", so the already-granted path costs one no-prompt call.
- V3-10 parent verification against the Chrome docs: `permissions.request()` "must be requested from
  inside a user gesture", prompts only when the new permissions produce warning messages the user has
  not already accepted, and after `permissions.remove()` "calling `permissions.request()` usually
  adds the permission back without prompting". So revoking after every scan does not turn the second
  scan into a second prompt — but the docs say "usually", so V3-11 must not assume it.
- V3-10 nothing under `src/` imports or calls the module yet; V3-11 wires it.

## Verification evidence

- V3-02 RED: `node --test` — 10 tests, 2 pass, 8 fail (`'Bookmarks bar/Example'` instead of
  `'Bookmarks bar'`).
- V3-02 GREEN: `node --test` — 10 pass, 0 fail. Re-run by the parent after a readability edit.
- V3-03 RED: `node --test` — 26 tests, 18 pass, 8 fail (empty/whitespace/undefined query returned
  `[]`; single-character queries returned `[]`).
- V3-03 GREEN: `node --test` — 26 pass, 0 fail. Re-run by the parent. A mutation check reintroducing
  both defects returned to 18 pass / 8 fail, so the tests detect the regression.
- `node --check src/shared/bookmarks.js`: exit 0.
- V3-03 design note: `minMatchCharLength` stays at `2`. Measured against the real vendored Fuse,
  `minMatchCharLength: 1` with `ignoreLocation: false` and `threshold: 0.25` drops matches far from
  the start of a field, so single-character queries use a deterministic case-insensitive substring
  filter over `title`/`url`/`folderPath` and never reach Fuse. Two-or-more-character search is
  unchanged.
- Native risk assessment for `16c3b91` vs `76c4446`: risk `medium` (`configuration_change` on
  `package.json`), `review_due: false`, reason `under_budget`. No review transaction started.
- **Not verified:** behaviour inside Chrome. The extension has not been loaded in a browser. The
  popup and sidepanel callers were read, not executed; they keep working because the public
  signatures are unchanged and both build their index with `createSearchIndex`.
- V3-04: `node --check src/popup/popup.js` exit 0; `node --test` 26 pass, 0 fail. No inline
  `<style>` block remains in `popup.html`. **Not verified:** that `chrome.sidePanel.open()` actually
  opens the panel, that `chrome.windows.getCurrent()` yields a usable `windowId` from a popup, and
  that the toolbar icon still shows the popup. This needs a real browser.

- V3-05: `node --test` 26 pass, 0 fail (writer and parent). `node --check
  src/background/service-worker.js` exit 0. Search across `src/` returns no reference to
  `bookmarksCache`, `CACHE_KEY`, `refreshCache`, the deleted duplicated `flattenBookmarks`,
  `chrome.storage`, `chrome.runtime.onMessage` or `chrome.runtime.sendMessage`. The live
  `flattenBookmarks` in `src/shared/bookmarks.js` is untouched and still imported by the tests.
- V3-05 **not verified:** behaviour in Chrome. A manifest with a service worker that only logs is
  valid MV3, but the extension has not been reloaded in a browser since the change.
- Native risk assessment for `6582b3e` vs `f88b161`: risk `medium` (`executable_change` on
  `src/background/service-worker.js`), 3 changed paths, 128 changed lines, `review_due: false`,
  reason `under_budget`. No review transaction started. Untracked `.atl/` was declared out of the
  candidate with `--untracked-scope=exclude`.

- V3-06: `node --test` 26 pass, 0 fail (writer and parent). `node --check` exit 0 on
  `src/popup/popup.js`, `src/sidepanel/sidepanel.js` and `src/shared/results.js`. One definition of
  the renderer remains (`renderResults` in `src/shared/results.js`); zero occurrences of
  `displayResults`. No reference to `results-header`, the four `*-header` classes, `result-tags` or
  `tag` remains anywhere in `src/`.
- V3-06 **not verified:** rendering in a browser. The renderer is DOM code, so no test was added —
  a fake DOM would test the fake. Both views must be eyeballed in Chrome after this change.
- V3-07: `node --test` 26 pass, 0 fail (writer and parent). `node --check` exit 0 on
  `src/shared/results.js`, `src/popup/popup.js`, `src/sidepanel/sidepanel.js`. Rows are
  `document.createElement('button')` with a single `click` listener; no `tabindex`, no `role`, no
  `onclick`, no row key handler anywhere in `src/`. Four `aria-label="Search bookmarks"` attributes
  exist and both placeholders are intact. `:focus-visible` rings exist for the rows and for both
  search inputs; the only two `outline: none` declarations target the inputs' `:focus` state and are
  overridden by the later `:focus-visible` rules. No inline style, inline script or inline event
  handler attribute in either HTML file, so the CSP holds.
- V3-07 contrast, measured by the parent with the WCAG relative-luminance formula: `#3498db` on
  white is 3.15:1, `#2980b9` on white is 4.30:1. The ring uses `#2980b9`.
- V3-07 **not verified:** focus order, the ring against a real render, and the screen-reader
  announcement. The writer ran a throwaway Node smoke check against a hand-rolled DOM stub outside
  the repo, which proves the renderer does not throw and emits the right elements; it proves
  nothing about layout, focus or announcement.
- V3-08 RED: `node --test` — 27 tests, 26 pass, 1 fail. The whole new file counts as one failing
  test because the import of `src/shared/pro.js` fails with `ERR_MODULE_NOT_FOUND` before any test
  registers. That is a weak RED: it proves the module did not exist, not that the behaviours were
  unwritten. The GREEN run is the real evidence.
- V3-08 GREEN: `node --test` — 41 tests, 41 pass, 0 fail (26 baseline + 15 new). `node --check
  src/shared/pro.js` exit 0. `isPro` is defined once and imported only by `tests/pro.test.js`; no
  `src/` module calls it yet. No `fetch`, `XMLHttpRequest`, `WebSocket` or remote script in the
  module. `chrome.storage` appears only inside this module.
- V3-08 mutation check by the writer: changing `return flag === true` to `return Boolean(flag)`
  gives 41 tests, 38 pass, 3 fail, so the strict-type gate is protected. File restored, 41 pass.
- V3-08 **not verified:** `chrome.storage.local.get` callback behaviour against the real browser.
  The tests assert the wiring shape against a `chrome` stub, which proves nothing about Chrome.

- V3-09 RED: `node --test` — 42 tests, 41 pass, 1 fail. Same weak RED as V3-08: the new file fails as
  a whole because the import of `src/shared/scanner.js` raises `ERR_MODULE_NOT_FOUND` before any test
  registers. The GREEN run is the real evidence.
- V3-09 GREEN: `node --test` — 92 tests, 92 pass, 0 fail (41 baseline + 51 new), wall clock 0.135 s,
  so nothing sleeps on a real timer. `node --check src/shared/scanner.js` exit 0.
- V3-09 mutation checks by the writer: widening `dead` to any 5xx gives 92 tests, 90 pass, 2 fail;
  removing the per-host tail wait gives 92 tests, 90 pass, 2 fail. File restored byte-identical,
  92 pass. The suite protects both the conservative classification and the host serialization.
- V3-09 purity searches: `src/shared/scanner.js` contains no `chrome`, no `document`, no `window`
  and no call to a global `fetch(` — the only fetch-shaped identifier is the injected `fetchImpl`.
  `tests/` imports no `node:http`, `node:https`, `node:net`, `node:dns` or `node:tls` and never
  touches `globalThis.fetch`, `XMLHttpRequest` or `WebSocket`.
- V3-09 **not verified:** a real request against a real server. The suite asserts against a stub
  fetch, so redirect handling, real `AbortController` semantics in Chrome and real `HEAD` behaviour
  (some servers answer `HEAD` differently) are untested. That belongs with V3-10/V3-11 in a browser.
- V3-10 RED: `node --test` — 93 tests, 92 pass, 1 fail, again the whole missing file failing at
  import. Same weak RED as V3-08 and V3-09.
- V3-10 GREEN: `node --test` — 117 tests, 117 pass, 0 fail (92 baseline + 25 new). `node --check
  src/shared/scan-permissions.js` exit 0. `manifest.json` parses; `git diff -- manifest.json` is one
  added line. No module under `src/` imports `scan-permissions` yet.
- V3-10 mutation checks by the writer: awaiting one microtask before `request()` gives 117 tests,
  116 pass, 1 fail; adding an awaited `contains()` pre-check gives 117 tests, 111 pass, 6 fail. So
  the suite protects the gesture ordering.
- V3-10 **not verified:** the real permission prompt, the real revoke, and whether a second scan
  re-prompts. All asserted against a stub `chrome.permissions`, which proves the lifecycle shape and
  nothing about Chrome.

## Memory mirror

Engram mirror `odd/smart-marker-v3-pro/tasks` — to be synced now that Engram resolves the project
as `smart-marker-plugin`. This file remains the source of truth.

## Open decisions added

- **D5 — `storage` permission.** **RESOLVED 2026-12-11: keep it and wire it in Phase B.** The Pro
  flag has to persist somewhere, and `chrome.storage.local` is the only sane place in MV3 without a
  server. The permission stops being dead in V3-08.

## Next step

V3-11 — scan UI in the side panel: progress, three buckets, explicit confirmation. This is the task
that wires `isPro()` and `withScanHostPermissions()` into the extension for the first time, so it
needs a real browser to verify.
