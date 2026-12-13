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
- [x] **V3-11a** — Scan UI in the side panel, read-only half: Pro gate with the free state (disabled
      control, honest copy, license activation form), scan with progress, three buckets. Deletes
      nothing.
- [x] **V3-11b** — Scan UI, destructive half: propose deleting dead bookmarks and require an explicit
      confirmation. Never deletes automatically, and never offers unverifiable items for deletion.
- [ ] **V3-12** — README and store listing: free vs Pro stated plainly, seller named, terms linked.
      **Drafted 2026-12-11, not publishable yet.** `README.md` and `docs/store-listing.md` are written;
      five placeholders and three external inputs are still missing.
- [x] **V3-13** — Signed license key verification behind `isPro()`: Ed25519 signature over canonical
      payload bytes, product and validity claims, clock-rollback guard, revocation blocklist shipped
      with the extension. Pure logic, RED first. Replaces the boolean flag V3-08 stored; the
      `isPro()` interface does not change.

## Open decisions

- **D2 — License mechanism.** **RESOLVED 2026-12-11: signed offline license keys, verified in the
  extension with Ed25519.** No database, no server, no account, no network request at verification
  time. Consequences: the Pro code still ships inside the package and the gate stays client-side, so
  the goal is to stop casual tampering, not to be unbreakable; the entitlement source of truth is the
  signature, not a stored boolean; revocation travels with extension updates, so it is slow; a leaked
  key can be shared; the license and the clock guard live in `chrome.storage.local`, never in
  `chrome.storage.sync`. The README promise "No data is sent to external servers" survives this
  choice, which is why the provider-hosted alternative was rejected.
- **D3 — Price model.** **RESOLVED 2026-12-11: one-time payment, US$6, lifetime license.** No
  expiry claim in the token, so `exp` stays absent. Reasons: an offline signed key has no automatic
  renewal, so an expiring licence would mean the buyer must come back, pay again and paste a new key;
  a lifetime licence keeps the free-state copy (`Pro feature — not unlocked yet.`) truthful, because
  there is no "your licence expired" state to distinguish from "you never bought"; and a subscription
  would require online revalidation, contradicting D2. At US$6 the net is about US$5.53 with Stripe
  (2.9% + US$0.30) or US$5.30 with PayPal Checkout (3.49% + US$0.49), so the fixed fee is the reason
  not to go lower.
- **D4 — Chain strategy.** **RESOLVED 2026-12-10: `stacked-to-main`.** Phase A merges to trunk first;
  Phase B branches off Phase A and merges to trunk afterwards.
- **D6 — Who sells and delivers the keys.** Direction decided 2026-12-11: a merchant of record, because
  the buyers are global and the seller lives in Colombia. Lemon Squeezy was ruled out (winding down,
  closed to new sellers on 2026-11-16). Stripe does not open accounts for Colombian businesses.
  **Dodo Payments is the first choice** (4% + 40¢ per US card transaction, +1.5% international, no
  monthly fee, free payouts except US$5 under US$1,000), with Paddle as the fallback (5% + 50¢, no
  international surcharge, bespoke pricing on request for products under US$10). Wompi, Bold and
  Mercado Pago were ruled out because they charge in COP for local buyers.
  - Dodo requirements found in its docs on 2026-12-11: an Individual account is accepted; a no-code
    payment link exists (`https://checkout.dodopayments.com/buy/{product_id}`); verification needs a
    **published website** showing pricing, Terms of Service, Privacy Policy, Refund and Cancellation
    Policy and a contact route before the Product Information Form is submitted; KYC through Persona
    with a government ID from an accepted country; bank account whose holder name matches the KYC
    name; reviews usually take 24 to 72 business hours; payouts need a separate monitoring review.
  - Not verified: that a Colombian ID is on Dodo's accepted list (eligibility follows the
    ID-issuing country), and who processes refunds in practice once Dodo is the seller of record.
  - Consequence still to apply: when the merchant of record is the seller, the "Who you are buying
    from" section of `docs/terms.html` must be rewritten, and the buyer-facing refund duties are
    governed first by the provider's policy.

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
- D2 resolved 2026-12-11: signed offline license keys (Ed25519), no database, no server, no network
  at verification time. D6 opened: who sells and delivers the keys (merchant of record or by hand).
- V3-13 complete. New pure module `src/shared/license.js` exports `LICENSE_TOKEN_PREFIX` (`SMK`),
  `SUPPORTED_LICENSE_VERSION` (`1`) and `verifyLicenseToken(token, { publicKey, productId, blocklist,
  now, highestVerifiedIat })`. Token format `SMK.<base64url(payloadBytes)>.<base64url(signature)>`;
  the signature covers the exact decoded payload bytes and the verifier never re-serializes a parsed
  object. Claims are `v`, `pid`, `iat`, optional `exp` and optional `oid`; no buyer email, and no
  token or payload is ever logged.
- V3-13 `pro.js` keeps its single consumer-facing export `isPro()`. Storage shape changed from the
  V3-08 boolean to `license` plus `licenseHighestIat` in `chrome.storage.local`, never `sync`. No
  migration: the V3-08 flag never reached a user.
- V3-13 rejection reasons: `missing-token`, `malformed-token`, `bad-prefix`, `bad-encoding`,
  `bad-signature`, `bad-payload`, `unsupported-version`, `product-mismatch`, `expired`, `revoked`,
  `clock-rollback`, `invalid-clock-guard`, `invalid-config`, `crypto-unavailable`,
  `internal-error`. The signature is verified **before** any claim is parsed, so nothing from an
  unsigned payload is ever trusted. Nothing throws.
- V3-13 clock guard: `licenseHighestIat` is raised only after an accepted verification and only
  upwards; a rejected token never writes. A failed storage write after an accepted verification does
  not revoke Pro, it only leaves the guard weaker. A corrupt stored guard fails closed.
- V3-13 revocation: `REVOKED_ORDER_IDS` ships as an empty frozen array, so revocation only travels
  with extension updates. That is the accepted cost of D2.
- **V3-13 blocking fact for any manual Pro test:** `PUBLIC_KEY_PLACEHOLDER` in `pro.js` is not a
  real key, so **every token fails verification and `isPro()` is `false` for everyone, including in
  the browser**, until the real public key ships. The V3-08 manual check (`chrome.storage.local.set({
  pro: true })`) no longer unlocks anything.
- V3-11 split by the parent into two work units so each stays reviewable: V3-11a (gate, activation,
  scan, progress, buckets — read-only) and V3-11b (deletion with explicit confirmation).
- V3-11a complete. `sidepanel.html`, `sidepanel.css` and `sidepanel.js` gained a "Dead-link scan"
  section: a `Scan bookmarks` button, a gate paragraph, a license activation form, two persistent
  `role="status"` regions and a results container. 673 insertions, 0 deletions.
- V3-11a free state (option A, approved by the user): the button is present but `disabled`, with the
  copy `Pro feature — not unlocked yet.` No price, no purchase link, no button that does nothing. The
  activation form sits next to it with a labelled `License key` input and an `Activate` button.
- V3-11a activation: `Activate` writes the token to `chrome.storage.local` under `license`, then
  re-evaluates `isPro()` and re-renders. An empty or whitespace input writes nothing. The token is
  never logged, never shown in a message and never written into the DOM. Activation grants nothing by
  itself: only the signature verification does.
- V3-11a scan: the click handler is a plain function that reaches `withScanHostPermissions` with no
  `await` before it, and the gate is enforced in code as well as through the `disabled` attribute.
  `fetch` is wrapped rather than passed unbound. Progress reads `Scanning… N of M`. Results show a
  count for each of the three buckets and list the dead and unverifiable items with a readable
  reason; OK items are a count only.
- V3-11a honesty in the UI: every outcome has its own copy, including "access declined", "request
  failed", "permissions API unavailable" and the case where host access could not be handed back.
  Raw error messages are never rendered, so no URL or token can leak through them.
- V3-11a known rough edge: the unverifiable list is unbounded, so a large collection renders a long
  list. Worth capping in V3-11b or later.
- V3-11b complete, and the unbounded-list rough edge from V3-11a is fixed in the same rendering code.
- V3-11b flow: the dead bucket gets `Delete N dead bookmarks` only when there is at least one dead
  item and nothing is running. Clicking it opens an inline confirmation (`role="group"`,
  `aria-label="Confirm bookmark deletion"`, no `window.confirm`) that states
  `This permanently deletes N bookmarks from Chrome. It cannot be undone. Nothing is deleted until
  you press the delete button below.`, lists every item with title and URL, and offers
  `Delete these N bookmarks` and `Cancel`. Focus goes to **Cancel**, never to the destructive button.
- V3-11b deletion path, verified by reading the code: the only `chrome.bookmarks.remove` call lives
  in `removeBookmark`; `removeBookmark` is called from exactly one place, `handleConfirmDelete`;
  `handleConfirmDelete` is wired only to the confirm button and refuses to run unless
  `confirmationOpen` is true. `handleRequestDelete` and `handleCancelDelete` contain no removal call.
  Deletion is sequential with a `try/catch` per item, so a rejected removal never aborts the rest.
- V3-11b after deletion: deleted ids are dropped from the scan payload and the counts are recomputed
  from the remaining results, never patched by hand; the bookmark list is reloaded with
  `fetchBookmarks()`, the search index is rebuilt and the search results re-render. Failures are
  reported: `Deleted N bookmarks.` plus `M could not be deleted.` when something failed, and
  `The bookmark list could not be refreshed, so the list above may be out of date.` when the reload
  fails. A new scan clears the payload and any open confirmation.
- V3-11b list cap: 50 rendered rows per list with an honest `and N more` line, while the heading
  counts stay the real totals. The confirmation list is deliberately **not** capped: a capped list
  would understate a destructive action.
- License issuance tool added 2026-12-11 (tooling, not a numbered task): `tools/issue-license.mjs`
  with two modes. `--generate-key --key <path>` writes a PKCS#8 PEM Ed25519 private key with mode
  `0600` and prints only the base64url raw public key, which is the exact value that must replace
  `PUBLIC_KEY_PLACEHOLDER` in `src/shared/pro.js`. `--key <path> --order <id> [--expires <ISO>]
  [--product <id>]` prints one token. The prefix and the supported version are imported from
  `src/shared/license.js`, so issuer and verifier cannot drift on them; the base64url encoder and the
  default product id are duplicated because `license.js` exports no encoder and `pro.js` does not
  export `PRODUCT_ID`, and a test asserts the product id duplication cannot drift. The tool warns
  loudly when the key path resolves inside the repository, and a new minimal `.gitignore` ignores
  `keys/` and `*.key` as a second layer.
- Policy pages drafted 2026-12-11, written inline by the parent rather than delegated: the content
  depends on facts already verified in this session, and the main risk was a writer inventing legal
  claims. `docs/terms.html` (adapted to Colombian law), `docs/privacy.html` and
  `docs/refund-policy.html`, all static, no scripts, with an HTML comment at the top of each saying
  it is a draft and not legal advice. Open placeholders: `[DELIVERY TIME]` and `[TAX NOTE]` in the
  terms, `[PAYMENT PROVIDER PRIVACY URL]` and `[RETENTION]` in the privacy policy. The point a lawyer
  must confirm is marked in the terms and in the refund policy: whether the right to retract is lost
  once the key has been activated.
- V3-12 drafted 2026-12-11 by a delegated writer; the parent read the diff and corrected one thing.
  `README.md` gained a "Free vs Pro" section (free: search, folder labels, popup, side panel; Pro:
  the dead-link scanner, US$6 one-time, lifetime, no subscription), how to buy and activate, who
  sells, and a line separating a donation from a purchase. Stale facts corrected: the clone URL
  pointed at `pablo-velilla` instead of the real `pabli44` remote, `storage` was described as unused,
  `optional_host_permissions` was not mentioned at all, and the project tree omitted five modules plus
  `tools/`, `docs/`, `tests/`, `odd/` and `package.json`.
- V3-12 parent correction: the writer wrote "No data is sent to the seller or to any server", which is
  false as an absolute because the scanner does contact the bookmarked sites. Both the README and the
  store listing now say that nothing is sent to the seller and that the extension talks to no server
  of its own, and that the only network requests it makes are the scan checks against the sites the
  user already bookmarked.
- V3-12 store listing draft in `docs/store-listing.md`: short description 125 characters (limit 132),
  detailed description 2,048 characters (limit 16,000), plain text with no markdown bullets. The
  first line of the detailed description states that Pro is the only paid part, which the Chrome Web
  Store policy requires, and the listing says Google is not the seller.
- V3-12 is **not publishable yet**. Missing: `[CHECKOUT_URL]` (pending the Dodo registration),
  `[TERMS_URL]`, `[PRIVACY_URL]`, `[REFUND_URL]` (the policy pages are not published anywhere),
  `[PAYMENT PROVIDER]` (Dodo is chosen but not approved), the real public key in `src/shared/pro.js`,
  and a decision on the MIT licence claim below.
- **Open defect found while writing V3-12:** `README.md` says the project is licensed under the MIT
  License, but the repository contains no `LICENSE` file of any kind. The README asserts a licence the
  repository does not carry. Not changed: adding or removing a licence is the maintainer's decision.
- **Open inconsistency:** `manifest.json`'s `description` is in Spanish while the store listing and
  the whole UI are in English. The store short description and the manifest description should agree.
- MIT licence resolved 2026-12-13: `LICENSE` added at the repository root with the standard MIT text,
  `Copyright (c) 2026 Pablo Velilla`. The README now points at the file instead of asserting the
  licence in prose, and it states that MIT covers the source code while unlocking the scanner is a
  separate purchase under the terms. The copyright line was chosen by the parent from the name
  already public in the terms and the README; the maintainer can correct the year or the name.
- **Terms discovery is the open gap, not the terms text.** The terms already say the version that
  applies is the one published on the day the buyer paid, and that later changes apply to later
  purchases only, so a repository update never changes what an existing buyer agreed to. What is
  missing is the route by which a person actually reaches that text: the side panel has no link to
  the terms (checked in `src/sidepanel/sidepanel.html`), the policy pages are not published, the
  checkout page is not set up, and the store listing still carries `[TERMS_URL]`.
- Plan for that gap, once the URLs exist: publish `docs/` at a stable URL, link the policies from the
  Pro section of the side panel, link them from the listing, and confirm that the payment provider
  shows or links the terms before payment, which is also one of its own onboarding requirements. Keep
  each published version under its date so a buyer can still read the text they accepted.
- Policy link row implemented 2026-12-13, inline by the parent: mechanical change across
  `src/shared/links.js` (new), `src/sidepanel/sidepanel.html`, `sidepanel.css`, `sidepanel.js` and
  `tests/links.test.js`, with no design question left open, which is why it was not delegated. The
  panel now shows `Terms · Privacy · Refund policy` under the scan section, opening in a new tab with
  `rel="noopener noreferrer"`, and each link is a real `<a href>` so it is reachable by keyboard.
- The row is gated on `POLICY_BASE_URL` in `src/shared/links.js`, which is empty on purpose:
  `buildPolicyLinks('')` returns `null`, the row stays hidden, and the panel never offers a link to an
  unpublished page. Publishing `docs/` and setting that one constant is the whole switch. Because of
  that gate the rendered row cannot be seen in Chrome yet, so its visual check is still pending; the
  URL building itself is covered by tests.
- Buy path implemented 2026-12-13, same session and same route: the module was renamed to
  `src/shared/links.js` because it now answers both questions, where the documents live and where the
  purchase happens. The gate shows `Buy Pro — US$6, one-time` as a link inside its own paragraph, so
  it appears exactly for someone who does not own Pro yet, and disappears with the gate once a key is
  activated. `CHECKOUT_URL` is empty, so `buildCheckoutLink('')` returns `null` and the link stays
  hidden.
- `buildCheckoutLink` accepts only absolute `http:` and `https:` addresses and rejects anything else,
  including `javascript:` and `data:` payloads, relative paths and plain text. That is deliberate: the
  value goes straight into an `href`, so the shape is validated rather than trusted.
- Landing page added 2026-12-13, inline by the parent: `docs/index.html`, the page the payment
  provider looks at during onboarding and the only way to make the Pages root resolve, since GitHub
  Pages does not list directories. It reuses the typography of the policy pages, carries no script,
  links the three policies with relative paths so they survive any base URL, and states plainly that
  the scanner is the paid part. The buy button keeps `[CHECKOUT_URL]` as its `href` so replacing the
  placeholder turns it into a working link with no markup change.
- GitHub Pages enabled by the maintainer 2026-12-13 on `trunk`, folder `/docs`. The build succeeded
  and `https://pabli44.github.io/smart-marker-plugin/{terms,privacy,refund-policy}.html` all answer
  200. **The policy pages are therefore public right now with `[DELIVERY TIME]` and `[TAX NOTE]`
  still in the terms**, which is harmless while nobody knows the URL but must be closed before the
  URL is given to the payment provider or linked anywhere.
- Both gates are now one edit away from working. The remaining work is external: publish `docs/` and
  fill `POLICY_BASE_URL`, register with the payment provider and fill `CHECKOUT_URL`. Until then the
  panel shows the gate text alone, which is the current, honest state. Test suite is 193 passing.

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
  **Verified in Chrome 2026-12-11** by the user: the panel opens from the popup button, the toolbar
  icon still shows the popup, and the popup input is alive with zero bookmarks.
- **Phase A exercised in Chrome 2026-12-11** by the user, all clean: extension reloads with the
  trimmed service worker and a clean service-worker console; the side panel has no header row and
  matches the popup; the focus ring is visible on the rows and on the search input; Tab reaches the
  rows and Enter and Space each open exactly one tab; the two empty states read correctly; the side
  panel button still opens the panel. The acceptance criterion "loaded in Chrome and exercised by a
  human at least once" is now met for Phase A.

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
- V3-13 RED: `node --test` — 129 tests, 122 pass, 7 fail (the whole new `license.test.js` plus the
  `pro.test.js` assertions that depend on it). Unlike V3-08…V3-10 this RED is meaningful: the gate
  tests were rewritten against the new contract before the module existed, so real assertions failed.
- V3-13 GREEN: `node --test` — 164 tests, 164 pass, 0 fail. `node --check` exit 0 on
  `src/shared/license.js` and `src/shared/pro.js`. No private key, seed or PEM material anywhere in
  the repo; the only key-shaped constant is the placeholder, which cannot decode to 32 bytes and is
  therefore rejected as `invalid-config`. No network call in either module. `isPro` is still the only
  consumer-facing export of `pro.js`, nothing outside `pro.js` imports `license.js`, and no module
  other than the tests calls `isPro` yet.
- V3-13 WebCrypto Ed25519 works in this environment (Node v24.18.0): the suite generates real key
  pairs and verifies real signatures, so verification is proven rather than mocked.
- V3-13 mutation checks by the writer, all restored: dropping the clock guard → 161/2; raising the
  guard before verification → 157/6; lenient base64url alphabet → 163/1; verifying a re-serialized
  payload → 162/2. One gap disclosed honestly: dropping the explicit 64-byte signature check is
  **not** detected, because WebCrypto rejects a wrong-length Ed25519 signature by itself; the
  explicit check exists to keep the reason code deterministic.
- V3-13 `tests/pro.test.js` went from 15 to 28 tests. The V3-08 boolean-flag assertions were
  replaced by token assertions, not silently dropped: absent token, non-string stored values,
  rejected storage reads, a throwing reader, a non-function override and the no-argument call all
  still resolve to `false`.
- V3-13 **not verified:** verification against a real key in Chrome, and the activation flow, which
  does not exist yet (V3-11 and D6).
  **Partly verified in Chrome 2026-12-11** by the user, running the real modules in the side panel
  console with a throwaway key pair generated in the browser: `isPro()` with the packaged placeholder
  key → `false`; `verifyLicenseToken` on a token signed by the throwaway key → `ok: true` with the
  expected claims; `isPro({ publicKey })` with that key and the token stored → `true`; `isPro()`
  with the packaged placeholder again → `false`. So Ed25519 verification through WebCrypto works
  inside Chrome, not only in Node. Still unverified: the activation form in the UI, and the enabled
  scan path, which stays unreachable until the real public key ships.
- V3-11a: `node --test` 164 pass, 0 fail (baseline preserved, no tests added). `node --check
  src/sidepanel/sidepanel.js` exit 0. `chrome.bookmarks.remove` appears nowhere in the diff or in
  `src/`. The only `await`s in `sidepanel.js` are in the gate re-render, the activation handler and
  the initial bookmark load — none in the scan click handler. No inline style, inline script or
  inline event handler attribute in `sidepanel.html`, so the CSP holds. The free state contains no
  price and no external link.
- V3-11a **not verified:** everything visual. The writer drove the real modules through a throwaway
  DOM stub outside the repo and saw the expected buckets, reasons and outcome copy, and one permission
  request for three in-flight clicks; that proves the wiring, not the browser. And because
  `PUBLIC_KEY_PLACEHOLDER` is not a real key, the enabled-button path cannot be reached manually at
  all until the real public key ships.
- V3-11b: `node --test` 164 pass, 0 fail (baseline preserved). `node --check
  src/sidepanel/sidepanel.js` exit 0. `sidepanel.html` is byte-identical, so no inline style, script
  or handler was introduced and the CSP holds. Grep shows a single `chrome.bookmarks.remove` call
  site and a single `removeBookmark` call site, both inside the confirmed path; the only deletion
  source is `result.bucket === 'dead'`, so no other bucket can reach deletion.
- V3-11b **not verified:** the real `chrome.bookmarks.remove` behaviour, the focus order, the
  announcement and the layout. The writer drove the flow through a throwaway DOM stub with the gate
  stubbed open and saw propose and cancel delete nothing, confirm remove only the dead ids, failures
  reported, the 50-cap applied and a rescan clearing an open confirmation. That proves the wiring,
  not Chrome.
- **Phase B engine exercised in Chrome 2026-12-11** by the user, from the side panel console with the
  real modules:
  - Without host permissions, `scanBookmarks` issues a real `HEAD` (`attempts: 1`) and every http URL
    comes back `unverifiable` / `network-error`; `chrome://extensions` comes back
    `unsupported-scheme` with `attempts: 0`; counts `{ total: 3, ok: 0, dead: 0, unverifiable: 3 }`.
    Nothing was `dead`. Chrome's console shows the real statuses (200 and 404) arriving at the
    network layer while the extension page is not allowed to read them, which is exactly why host
    permissions are required and why the engine cannot be fooled into calling a link dead.
  - Full cycle with `withScanHostPermissions` on a click: Chrome showed the additional-permissions
    prompt, so the request does travel inside the user gesture; after accepting, `granted: true`,
    `reason: 'scan-completed'`, results `ok` / `http-200`, `dead` / `http-404` and
    `unverifiable` / `unsupported-scheme`, `revoked: true`, and `chrome.permissions.contains` for
    `https://*/*` returned `false` afterwards.
  - Accidental extra evidence: one run where the scan callback threw a `ReferenceError` still
    returned `granted: true`, `revoked: true`, `reason: 'scan-failed'` with the error preserved and
    nothing escaping. The revoke in `finally` holds on the failure path.
- Still unverified in Chrome after these checks: every V3-11 path (the scan section, the activation
  form, the deletion confirmation), because the enabled path is unreachable while
  `PUBLIC_KEY_PLACEHOLDER` is not a real key.
- Issuance tool: `node --test` 184 pass, 0 fail (164 baseline + 20 new). `node --check
  tools/issue-license.mjs` exit 0. End-to-end run by the parent with a throwaway key outside the
  repo: a minted token verifies `ok: true` with claims `v: 1`, `pid: 'smart-marker-pro'`, `iat` and
  `oid`; against a different product id it returns `product-mismatch`; against a different public key
  it is rejected. The throwaway key was deleted afterwards. No key material exists in the repository.

## Memory mirror

Engram mirror `odd/smart-marker-v3-pro/tasks` — to be synced now that Engram resolves the project
as `smart-marker-plugin`. This file remains the source of truth.

## Open decisions added

- **D5 — `storage` permission.** **RESOLVED 2026-12-11: keep it and wire it in Phase B.** The Pro
  flag has to persist somewhere, and `chrome.storage.local` is the only sane place in MV3 without a
  server. The permission stops being dead in V3-08.

## Next step

V3-12 — README and store listing: free vs Pro stated plainly (now decidable: D3 is US$6 one-time,
lifetime), seller named, terms linked. Three inputs are still missing and only the user can supply
them: the seller identity for the listing, a terms and refund page, and the checkout link (D6).
The real public key must also replace `PUBLIC_KEY_PLACEHOLDER` in `src/shared/pro.js` before any of
this ships.
