# smart-marker v3 — bug-free base + first Pro feature

Branch: `feat/smart-marker-v3-pro` (from `trunk` @ `76c4446`)
Status: planning — no source file modified yet.

## Objective

Ship a v3 that (1) fixes the five defects that survived the v2 refactor, (2) proves the fixes with
real behavioural verification instead of a syntax check, and (3) adds the first Pro feature: a
dead-link scanner for the user's bookmarks.

## Problem

The v2 refactor was merged (PR #7) with its task document marking all 10 tasks complete, while its
own acceptance criteria were unmet and five defects survived:

1. `folderName` returns the bookmark's own title instead of its folder. `src/shared/bookmarks.js:43-47`
   builds `currentPath` including the node's title *before* the `node.url` check. Affects every row.
   Duplicated in `src/background/service-worker.js:11-37`.
2. Empty query returns `[]` because `fuse.getCollection()` does not exist in the vendored Fuse 7.0.0
   (`src/shared/bookmarks.js:100-105`; 0 matches in `src/vendor/fuse.min.js`, `getIndex` exists).
   Clearing the search box wipes the list.
3. `minMatchCharLength: 2` (`bookmarks.js:85`) makes single-character queries always empty.
4. The service worker writes `chrome.storage.local.bookmarksCache` but nothing ever reads it
   (no `storage.local.get` anywhere in `src/`). README advertises a "warm cache" that does not exist.
5. No `chrome.sidePanel` API call exists, so the registered side panel cannot be opened from the
   extension. README implies otherwise.

Root cause of the process failure: verification evidence was `node --check` (syntax only) and the
extension was never loaded in a browser.

## Why

A paywall on top of a product whose headline feature silently lies is a liability. The base must be
correct and provably verified before any Pro gate is added. The Pro feature exists to test whether
anyone will pay for this tool at all.

## Scope

In scope:
- Fix defects 1-5.
- Zero-dependency behavioural test harness for the pure logic.
- Deduplicate popup/sidepanel rendering; remove dead tag CSS and the dead message handler.
- Accessibility pass on the result list.
- Dead-link scanner as the first Pro feature, behind a license gate interface.
- Honest README and store listing (free vs Pro stated plainly).

Out of scope for this slice:
- Backup/restore and cross-browser migration (candidate second Pro feature — open decision D1).
- Dark mode, keyboard shortcuts, Firefox, sync.
- Any bundler, framework, or TypeScript migration.

## Constraints

- Manifest V3, vanilla JS ES modules, no build step. `package.json` may exist only to run
  `node --test`; it must not introduce runtime dependencies.
- No new required permissions in the manifest. Host access must be requested on demand
  (`optional_host_permissions` + `chrome.permissions.request()`), and revoked after a scan.
- Pro code must ship inside the package and be unlocked by a flag: MV3 forbids loading code from a
  server, and the store treats it as a policy violation.
- Never auto-delete a bookmark. Every destructive action is proposed and explicitly confirmed.
- The extension must keep working fully for users who never pay.

## Authorized scope

Fix the defects above and add the dead-link Pro feature in this repository, on this branch, with
work-unit commits. Push, pull request and merge remain the user's decisions.

## Acceptance criteria

- Searching, clearing the search box, and single-character queries all return correct results.
- The folder badge and tooltip show the containing folder, never the bookmark's own title.
- No write-only cache remains: either the cache is read, or it is deleted and the README stops
  advertising it.
- The side panel is reachable from the extension UI.
- `npm test` (or `node --test`) passes and would fail if any of defects 1-3 were reintroduced.
- The extension loads in Chrome and the acceptance paths are exercised by a human at least once.
- A scan classifies links into dead / unverifiable / ok without deleting anything automatically.

## Applicable checks

- `node --test` for pure logic (`src/shared/*`, scanner classification).
- Manual load of the unpacked extension in Chrome for UI, permissions and messaging behaviour.

## TDD resolution

Mode: **on**, source: **proposed for this slice** (no prior project configuration exists; the v2
document explicitly placed automated tests out of scope, which is what allowed the defects through).
Runner: `node --test` (Node v24.18.0, zero dependencies).
RED before GREEN for every logic change; UI-only changes are verified manually.

## Delivery strategy

`ask-on-risk`. Forecast for the full slice exceeds ~400 authored changed lines, so the work will be
split into PR slices at phase boundaries; the split and chain strategy are decided before the first
PR is opened.

## Route declaration

| Task | Route | Trigger evidence |
| --- | --- | --- |
| V3-01 | delegated writer | 2+ non-trivial files (harness + tests) |
| V3-02 … V3-05 | delegated writer | 2+ non-trivial files each, shared module touched |
| V3-06 | delegated writer | 2 files (popup + sidepanel) |
| V3-07 | inline | single-file decisions, no research |
| V3-08 | delegated writer | new module + tests |
| V3-09 | delegated writer | scanner engine + tests |
| V3-10 | delegated writer | manifest + permission flow + UI |
| V3-11 | delegated writer | sidepanel UI, several files |
| V3-12 | delegated writer | README + listing |

## Tasks

- [x] **V3-01** — Test harness: `package.json` with `"test": "node --test"`, `tests/` for pure
      modules, no runtime dependencies.
- [x] **V3-02** — Fix `flattenBookmarks` folder path in `src/shared/bookmarks.js`; RED test first.
      The copy in `src/background/service-worker.js` is **not** fixed here: V3-05 deletes it together
      with the write-only cache.
- [ ] **V3-03** — Fix empty-query behaviour and single-character queries; RED tests first.
- [ ] **V3-04** — Side panel reachable from the popup (button + `chrome.sidePanel.open()`), keeping
      the popup as the default action click.
- [ ] **V3-05** — Remove the write-only cache and the dead `ERROR` message handler; correct the README.
- [ ] **V3-06** — Extract the duplicated `displayResults` into a shared renderer; delete dead tag CSS.
- [ ] **V3-07** — Accessibility pass: focusable rows, keyboard activation, labels, visible focus ring.
- [ ] **V3-08** — Pro gate module with a single `isPro()` interface; provider wiring deferred.
- [ ] **V3-09** — Dead-link scanner engine as pure logic: classification rules, concurrency limit,
      per-host politeness, timeout. RED tests first.
- [ ] **V3-10** — Optional host permissions: request on scan, revoke after.
- [ ] **V3-11** — Scan UI in the side panel: progress, buckets, explicit confirmation for bulk actions.
- [ ] **V3-12** — README and store listing: state free vs Pro plainly, name the seller, link terms.

## Open decisions

- **D1 — Pro scope.** **RESOLVED 2026-12-10: dead-link cleanup only.** Backup/restore and
  cross-browser migration move to a later slice.
- **D2 — License mechanism.** Provider and validation shape (ExtensionPay, Paddle/Polar/Dodo with
  license keys, or Stripe plus a small server). Chrome Web Store payments are gone since 2021-02-01
  and there are no plans to restore them. *Blocking V3-08 wiring, not V3-01…V3-07.*
- **D3 — Price model.** Recommendation: one-time purchase, not subscription.

## Progress

- V3-01 and V3-02 complete on `feat/smart-marker-v3-pro`. Work-unit commit recorded below.
- Route: delegated writer for both tasks (4 files touched). Parent re-ran the verification commands
  and read the diff before committing.

## Verification evidence

- V3-02 RED (before the fix): `node --test` — 10 tests, 2 pass, 8 fail. Failures showed
  `'Bookmarks bar/Example'` instead of `'Bookmarks bar'` and `'Bookmarks bar/Dev/MDN'` instead of
  `'Bookmarks bar/Dev'`, i.e. the bookmark title leaking into `folderPath`.
- V3-02 GREEN (after the fix): `node --test` — 10 tests, 10 pass, 0 fail.
- `node --check src/shared/bookmarks.js`: exit 0.
- Parent spot check: `node --test` re-run by the parent after a readability edit to the segment
  expression — 10 pass, 0 fail.
- Not verified: behaviour inside Chrome. The extension has not been loaded in a browser in this slice.

## Memory mirror

Engram mirror `odd/smart-marker-v3-pro/tasks` is **pending**: Engram could not resolve a safe project
identity from this workspace (`ambiguous project: multiple git repos found in cwd`). This file is the
source of truth until the mirror is synchronised.

## Next step

V3-03 — fix empty-query behaviour and single-character queries, RED tests first. The vendored
Fuse 7.0.0 has no `getCollection()`, so `searchBookmarks` needs an explicit source for the
"no query" case.
