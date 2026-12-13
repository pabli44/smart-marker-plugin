// @ts-check

// SmartMarker Side Panel Logic
import { fetchBookmarks, createSearchIndex, searchBookmarks } from '../shared/bookmarks.js';
import { renderResults } from '../shared/results.js';
import { isPro } from '../shared/pro.js';
import { withScanHostPermissions } from '../shared/scan-permissions.js';
import { scanBookmarks } from '../shared/scanner.js';
import { CHECKOUT_LINK, POLICY_LINKS } from '../shared/links.js';

console.log('Side panel loaded');

// Copy shown under the "no bookmarks" empty state heading.
const EMPTY_STATE_TIPS = [
  { text: '💡 Tip: Save bookmarks in Chrome to use with SmartMarker.', emphasis: 'strong' },
  { text: 'You can organize your bookmarks in folders for better management', emphasis: 'small' }
];

/**
 * Key under which the raw license token is stored in `chrome.storage.local`.
 *
 * Mirrors the module-private `LICENSE_KEY` in `src/shared/pro.js`, which is the module that reads
 * it. It is duplicated here on purpose rather than exported: `pro.js` exposes exactly one
 * consumer-facing function and that contract must not widen. If the key ever changes in `pro.js`,
 * it has to change here too — the activation flow below is the only writer of that key.
 */
const LICENSE_STORAGE_KEY = 'license';

/** Copy shown next to the disabled scan button while the gate is closed. */
const SCAN_GATE_COPY = 'Pro feature — not unlocked yet.';

/**
 * Maximum number of rows rendered in a dead or unverifiable list.
 *
 * The counts shown in the bucket headings are always the real totals: only the rendered rows are
 * capped, and the remainder is acknowledged with an `and N more` line instead of being hidden.
 */
const SCAN_LIST_CAP = 50;

/**
 * Policy pages offered at the bottom of the panel, in display order.
 *
 * The keys match the shape `buildPolicyLinks` returns; the labels are what the user reads.
 */
const POLICY_LABELS = [
  { key: 'terms', label: 'Terms' },
  { key: 'privacy', label: 'Privacy' },
  { key: 'refund', label: 'Refund policy' }
];

/**
 * Machine-readable scanner reasons that have no HTTP status in them, mapped to readable copy.
 * `http-*` reasons are handled separately because they carry the status.
 */
const REASON_COPY = {
  timeout: 'The server did not answer in time',
  'network-error': 'The request failed before any answer arrived',
  'invalid-response': 'The server sent a response that could not be read',
  'missing-url': 'This bookmark has no address',
  'invalid-url': 'The address could not be read as a URL',
  'unsupported-scheme': 'Not an http or https address',
  'fetch-unavailable': 'Scanning is not available in this browser'
};

/**
 * Turn a machine-readable scanner reason into readable copy.
 *
 * @param {string} reason
 * @returns {string}
 */
function readableReason(reason) {
  if (reason === 'http-404') {
    return 'Page not found (HTTP 404)';
  }

  if (reason === 'http-410') {
    return 'Page is gone (HTTP 410)';
  }

  if (typeof reason === 'string' && reason.startsWith('http-')) {
    return `Server answered HTTP ${reason.slice('http-'.length)}`;
  }

  if (typeof reason === 'string' && Object.prototype.hasOwnProperty.call(REASON_COPY, reason)) {
    return REASON_COPY[reason];
  }

  return `Unrecognised result (${String(reason)})`;
}

/**
 * Build one row of a dead/unverifiable list.
 *
 * Every value goes in through `textContent`: a bookmark title or URL is untrusted input and must
 * never be parsed as markup.
 *
 * @param {{title: ?string, url: ?string, reason: string}} result
 * @returns {HTMLElement}
 */
function createScanItem(result) {
  const item = document.createElement('li');
  item.className = 'scan-item';

  const titleEl = document.createElement('span');
  titleEl.className = 'scan-item-title';
  titleEl.textContent = result.title || 'No title';

  const urlEl = document.createElement('span');
  urlEl.className = 'scan-item-url';
  urlEl.textContent = result.url || 'No URL';

  const reasonEl = document.createElement('span');
  reasonEl.className = 'scan-item-reason';
  reasonEl.textContent = readableReason(result.reason);

  item.appendChild(titleEl);
  item.appendChild(urlEl);
  item.appendChild(reasonEl);

  return item;
}

/**
 * Build one bucket block: a heading with its count, an explanatory note and an optional list.
 *
 * The heading count is the real total. The rendered rows are capped at `SCAN_LIST_CAP`, and the
 * remainder is stated in an `and N more` line rather than silently dropped.
 *
 * @param {string} label
 * @param {number} count
 * @param {string} note
 * @param {Array<Object>} items
 * @param {HTMLElement} [action] optional controls appended under the list
 * @returns {HTMLElement}
 */
function createScanBucket(label, count, note, items, action) {
  const bucket = document.createElement('div');
  bucket.className = 'scan-bucket';

  const heading = document.createElement('h3');
  heading.className = 'scan-bucket-heading';

  const labelEl = document.createElement('span');
  labelEl.className = 'scan-bucket-label';
  labelEl.textContent = label;

  const countEl = document.createElement('span');
  countEl.className = 'scan-count';
  countEl.textContent = String(count);

  heading.appendChild(labelEl);
  heading.appendChild(countEl);
  bucket.appendChild(heading);

  const noteEl = document.createElement('p');
  noteEl.className = 'scan-bucket-note';
  noteEl.textContent = note;
  bucket.appendChild(noteEl);

  if (items.length > 0) {
    const list = document.createElement('ul');
    list.className = 'scan-list';

    const visible = items.slice(0, SCAN_LIST_CAP);

    visible.forEach(result => {
      list.appendChild(createScanItem(result));
    });

    bucket.appendChild(list);

    const hidden = items.length - visible.length;

    if (hidden > 0) {
      const moreEl = document.createElement('p');
      moreEl.className = 'scan-list-more';
      moreEl.textContent = `and ${hidden} more`;
      bucket.appendChild(moreEl);
    }
  }

  if (action) {
    bucket.appendChild(action);
  }

  return bucket;
}

/**
 * Normalize a scan payload into `{ results, counts }` with counts recomputed from the results.
 *
 * Recomputing is what keeps the buckets honest after a deletion: the caller drops the deleted
 * results and the counts follow from what is left, instead of being patched by hand.
 *
 * @param {*} scanResult value `scanBookmarks` resolved with, or a `{ results }` shape
 * @returns {{results: Array<Object>, counts: {total: number, ok: number, dead: number, unverifiable: number}}}
 */
function normalizeScanPayload(scanResult) {
  const payload = scanResult && typeof scanResult === 'object' ? scanResult : {};
  const results = Array.isArray(payload.results)
    ? payload.results.filter(result => result && typeof result === 'object')
    : [];

  const counts = { total: results.length, ok: 0, dead: 0, unverifiable: 0 };

  results.forEach(result => {
    if (result.bucket === 'ok' || result.bucket === 'dead' || result.bucket === 'unverifiable') {
      counts[result.bucket] += 1;
    }
  });

  return { results, counts };
}

/**
 * Render the three buckets of a completed scan.
 *
 * Only `dead` and `unverifiable` are listed; `ok` is a count, because rendering every working
 * bookmark would bury the handful of rows the user actually came to read.
 *
 * @param {HTMLElement} container
 * @param {*} scanResult value `scanBookmarks` resolved with
 * @param {{deadAction?: HTMLElement|null}} [options] controls appended to the dead bucket; this
 *   function never creates a deletion control of its own, it only places the one it is handed.
 * @returns {void}
 */
function renderScanResults(container, scanResult, options = {}) {
  if (!container) {
    return;
  }

  const { results, counts } = normalizeScanPayload(scanResult);
  const { deadAction = null } = options && typeof options === 'object' ? options : {};

  const dead = results.filter(result => result.bucket === 'dead');
  const unverifiable = results.filter(result => result.bucket === 'unverifiable');

  container.replaceChildren(
    createScanBucket(
      'Dead links',
      counts.dead,
      'The server answered that the page is gone. Nothing is removed automatically.',
      dead,
      deadAction
    ),
    createScanBucket(
      'Unverifiable',
      counts.unverifiable,
      'Shown for information only: the answer was not strong enough to call the link dead.',
      unverifiable
    ),
    createScanBucket(
      'OK',
      counts.ok,
      'Links that answered normally. They are counted, not listed.',
      []
    )
  );

  container.hidden = false;
}

/**
 * Remove one bookmark by id.
 *
 * Rejects instead of throwing on any failure, so the caller can keep going through the list and
 * report honestly how many removals did not succeed.
 *
 * @param {string} id
 * @returns {Promise<void>}
 */
function removeBookmark(id) {
  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.bookmarks || typeof chrome.bookmarks.remove !== 'function') {
      reject(new Error('chrome.bookmarks.remove is not available'));
      return;
    }

    try {
      chrome.bookmarks.remove(id, () => {
        const lastError = chrome.runtime && chrome.runtime.lastError;

        if (lastError) {
          reject(new Error(lastError.message || 'The bookmark could not be removed'));
          return;
        }

        resolve();
      });
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/**
 * Persist a license token in `chrome.storage.local`.
 *
 * The token is written and never read back here: whether it unlocks anything is decided solely by
 * `isPro()`, which verifies the signature. Writing a token grants nothing by itself.
 *
 * @param {string} token
 * @returns {Promise<void>}
 */
function writeLicenseToken(token) {
  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      reject(new Error('chrome.storage.local is not available'));
      return;
    }

    chrome.storage.local.set({ [LICENSE_STORAGE_KEY]: token }, () => {
      const lastError = chrome.runtime && chrome.runtime.lastError;

      if (lastError) {
        reject(new Error(lastError.message || 'Could not write chrome.storage.local'));
        return;
      }

      resolve();
    });
  });
}

/**
 * Fills the policy link row and reveals it.
 *
 * The row stays hidden while `POLICY_LINKS` is `null`, which is the case until the pages in
 * `docs/` are published at `POLICY_BASE_URL`. Offering a link to an unpublished page would be worse
 * than offering none, so the row is built only from URLs that actually exist.
 */
function initPolicyLinks() {
  const nav = document.getElementById('sidepanelPolicyLinks');
  if (!nav || !POLICY_LINKS) {
    return;
  }

  const available = POLICY_LABELS.filter(({ key }) => Boolean(POLICY_LINKS[key]));

  available.forEach(({ key, label }, index) => {
    if (index > 0) {
      const divider = document.createElement('span');
      divider.className = 'policy-divider';
      divider.textContent = '·';
      divider.setAttribute('aria-hidden', 'true');
      nav.append(divider);
    }

    const link = document.createElement('a');
    link.className = 'policy-link';
    link.href = POLICY_LINKS[key];
    link.textContent = label;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    nav.append(link);
  });

  if (nav.childElementCount === 0) {
    return;
  }

  nav.hidden = false;
}

/**
 * Points the "Buy Pro" link at the checkout page and reveals it.
 *
 * The link sits inside the gate, so it shows up exactly for the people who do not own Pro yet. It
 * stays hidden while `CHECKOUT_LINK` is `null`, which is the case until a checkout URL is configured,
 * because a purchase button that leads nowhere is worse than no button.
 */
function initScanBuyLink() {
  const link = document.getElementById('sidepanelScanBuyLink');
  if (!link || !CHECKOUT_LINK) {
    return;
  }

  link.href = CHECKOUT_LINK;
  link.hidden = false;
}

/**
 * Wire the dead-link scan section.
 *
 * @param {{
 *   getBookmarks: () => Array<Object>,
 *   reloadBookmarks: () => Promise<void>
 * }} deps the bookmarks the panel already loaded, and a callback that refetches them, rebuilds the
 * search index and re-renders the search results
 * @returns {void}
 */
function initScanSection(deps) {
  const scanBtn = document.getElementById('sidepanelScanBtn');
  const gateEl = document.getElementById('sidepanelScanGate');
  const gateTextEl = document.getElementById('sidepanelScanGateText');
  const activationForm = document.getElementById('sidepanelActivationForm');
  const licenseInput = document.getElementById('sidepanelLicenseInput');
  const activationMessageEl = document.getElementById('sidepanelActivationMessage');
  const scanStatusEl = document.getElementById('sidepanelScanStatus');
  const scanResultsEl = document.getElementById('sidepanelScanResults');

  const { getBookmarks, reloadBookmarks } = deps && typeof deps === 'object' ? deps : {};

  let proUnlocked = false;
  let scanInProgress = false;
  let deletionInProgress = false;
  let confirmationOpen = false;
  /** @type {{results: Array<Object>, counts: Object}|null} */
  let lastScanPayload = null;

  /**
   * @param {number} count
   * @param {string} noun
   * @returns {string}
   */
  function countNoun(count, noun) {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
  }

  /**
   * The dead items currently on screen. This is the only source a deletion may ever read from:
   * items in the `unverifiable` and `ok` buckets never reach it.
   * @returns {Array<Object>}
   */
  function currentDeadItems() {
    if (!lastScanPayload) {
      return [];
    }

    return lastScanPayload.results.filter(result => result && result.bucket === 'dead');
  }

  /**
   * @param {string} text
   * @returns {void}
   */
  function setActivationMessage(text) {
    if (activationMessageEl) {
      activationMessageEl.textContent = text;
    }
  }

  /**
   * @param {string} text
   * @returns {void}
   */
  function setScanStatus(text) {
    if (scanStatusEl) {
      scanStatusEl.textContent = text;
    }
  }

  /**
   * Drop every scan result and any open confirmation. Also the reset used when a new scan starts.
   * @returns {void}
   */
  function clearScanResults() {
    lastScanPayload = null;
    confirmationOpen = false;

    if (scanResultsEl) {
      scanResultsEl.replaceChildren();
      scanResultsEl.hidden = true;
    }
  }

  /**
   * The button is disabled for three independent reasons: the gate is closed, a scan is running, or
   * a confirmed deletion is running.
   * @returns {void}
   */
  function updateScanButton() {
    if (scanBtn) {
      scanBtn.disabled = !proUnlocked || scanInProgress || deletionInProgress;
    }
  }

  /**
   * Build the inline confirmation. It lists every bookmark that would be deleted, and it deletes
   * nothing: the destructive button is wired to `handleConfirmDelete`, the only handler that calls
   * `removeBookmark`.
   * @param {Array<Object>} dead
   * @returns {HTMLElement}
   */
  function createConfirmation(dead) {
    const box = document.createElement('div');
    box.className = 'scan-confirm';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Confirm bookmark deletion');

    const text = document.createElement('p');
    text.className = 'scan-confirm-text';
    text.textContent = `This permanently deletes ${countNoun(dead.length, 'bookmark')} from Chrome. It cannot be undone. Nothing is deleted until you press the delete button below.`;
    box.appendChild(text);

    const list = document.createElement('ul');
    list.className = 'scan-confirm-list';

    dead.forEach(result => {
      const item = document.createElement('li');
      item.className = 'scan-confirm-item';

      const titleEl = document.createElement('span');
      titleEl.className = 'scan-item-title';
      titleEl.textContent = result.title || 'No title';

      const urlEl = document.createElement('span');
      urlEl.className = 'scan-item-url';
      urlEl.textContent = result.url || 'No URL';

      item.appendChild(titleEl);
      item.appendChild(urlEl);
      list.appendChild(item);
    });

    box.appendChild(list);

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'scan-confirm-delete';
    confirmBtn.textContent = `Delete these ${countNoun(dead.length, 'bookmark')}`;
    confirmBtn.addEventListener('click', handleConfirmDelete);

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'scan-confirm-cancel';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', handleCancelDelete);

    box.appendChild(confirmBtn);
    box.appendChild(cancelBtn);

    return box;
  }

  /**
   * Build the controls of the dead bucket, or `null` when no deletion may be offered at all.
   *
   * The button exists only for `dead` items, only when there is at least one, and never while a
   * scan or a deletion is running.
   * @returns {HTMLElement|null}
   */
  function createDeadAction() {
    if (scanInProgress || deletionInProgress) {
      return null;
    }

    const dead = currentDeadItems();

    if (dead.length === 0) {
      return null;
    }

    if (confirmationOpen) {
      return createConfirmation(dead);
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'scan-delete-button';
    button.textContent = `Delete ${countNoun(dead.length, 'dead bookmark')}`;
    button.addEventListener('click', handleRequestDelete);

    return button;
  }

  /**
   * Render the current scan payload, together with whatever deletion controls are allowed.
   * @returns {void}
   */
  function renderScanView() {
    if (!lastScanPayload) {
      clearScanResults();
      return;
    }

    renderScanResults(scanResultsEl, lastScanPayload, { deadAction: createDeadAction() });
  }

  /**
   * Open the confirmation. This handler deletes nothing.
   * @returns {void}
   */
  function handleRequestDelete() {
    if (scanInProgress || deletionInProgress || currentDeadItems().length === 0) {
      return;
    }

    confirmationOpen = true;
    renderScanView();

    // The destructive button is never the focus target of the section: Cancel takes it.
    const cancelBtn = scanResultsEl && scanResultsEl.querySelector('.scan-confirm-cancel');

    if (cancelBtn) {
      cancelBtn.focus();
    }
  }

  /**
   * Close the confirmation. This handler deletes nothing.
   * @returns {void}
   */
  function handleCancelDelete() {
    if (deletionInProgress) {
      return;
    }

    confirmationOpen = false;
    renderScanView();

    const triggerBtn = scanResultsEl && scanResultsEl.querySelector('.scan-delete-button');

    if (triggerBtn) {
      triggerBtn.focus();
    }
  }

  /**
   * The one and only deletion path. It is reachable only from the confirm button.
   * @returns {Promise<void>}
   */
  async function handleConfirmDelete() {
    if (!confirmationOpen || deletionInProgress || scanInProgress) {
      return;
    }

    const dead = currentDeadItems();

    if (dead.length === 0) {
      confirmationOpen = false;
      renderScanView();
      return;
    }

    deletionInProgress = true;
    updateScanButton();
    setScanStatus('Deleting…');

    // Grey the two buttons out for the duration: the handlers already refuse a second run, this
    // makes the refusal visible instead of silent.
    if (scanResultsEl) {
      scanResultsEl
        .querySelectorAll('.scan-confirm-delete, .scan-confirm-cancel')
        .forEach(button => {
          button.disabled = true;
        });
    }

    const deletedIds = new Set();
    /** @type {Array<Object>} */
    const failed = [];

    // Sequential on purpose: a rejected removal must never abort the rest, and one at a time keeps
    // the count honest when a bookmark was already deleted somewhere else.
    for (const result of dead) {
      if (typeof result.id !== 'string' || result.id === '') {
        failed.push(result);
        continue;
      }

      try {
        await removeBookmark(result.id);
        deletedIds.add(result.id);
      } catch {
        failed.push(result);
      }
    }

    deletionInProgress = false;
    confirmationOpen = false;

    if (deletedIds.size > 0 && lastScanPayload) {
      const remaining = lastScanPayload.results.filter(result => !deletedIds.has(result.id));
      lastScanPayload = normalizeScanPayload({ results: remaining });
    }

    let refreshed = true;

    try {
      await reloadBookmarks();
    } catch {
      refreshed = false;
    }

    let message = `Deleted ${countNoun(deletedIds.size, 'bookmark')}.`;

    if (failed.length > 0) {
      message += ` ${countNoun(failed.length, 'bookmark')} could not be deleted.`;
    }

    if (!refreshed) {
      message += ' The bookmark list could not be refreshed, so the list above may be out of date.';
    }

    updateScanButton();
    renderScanView();
    setScanStatus(message);
  }

  /**
   * Re-evaluate the gate and re-render the section for the current entitlement.
   * @returns {Promise<void>}
   */
  async function renderScanSection() {
    proUnlocked = await isPro();

    if (gateEl) {
      if (gateTextEl) {
        gateTextEl.textContent = proUnlocked ? '' : SCAN_GATE_COPY;
      }
      gateEl.hidden = proUnlocked;
    }

    if (activationForm) {
      activationForm.hidden = proUnlocked;
    }

    updateScanButton();
  }

  /**
   * @param {{completed: number, total: number}} event
   * @returns {void}
   */
  function handleScanProgress(event) {
    if (!event) {
      return;
    }

    setScanStatus(`Scanning… ${event.completed} of ${event.total}`);
  }

  /**
   * Translate the outcome of `withScanHostPermissions` into copy the user can act on.
   * @param {Object} outcome
   * @returns {string}
   */
  function describeOutcome(outcome) {
    const reason = outcome && typeof outcome.reason === 'string' ? outcome.reason : '';

    switch (reason) {
      case 'scan-completed': {
        const payload = outcome.result && typeof outcome.result === 'object' ? outcome.result : {};
        const counts = payload.counts && typeof payload.counts === 'object' ? payload.counts : {};
        const dead = Number(counts.dead) || 0;
        const unverifiable = Number(counts.unverifiable) || 0;
        const ok = Number(counts.ok) || 0;

        return `Scan complete. ${dead} dead, ${unverifiable} unverifiable, ${ok} OK. Nothing was deleted.`;
      }
      case 'scan-failed':
        return 'The scan stopped with an error before it finished. Nothing was deleted.';
      case 'denied':
        return 'Access to the bookmarked sites was declined, so no scan ran. Nothing was deleted.';
      case 'request-failed':
        return 'The request for access to the bookmarked sites failed, so no scan ran. Nothing was deleted.';
      case 'api-unavailable':
        return 'This browser does not expose the permissions API, so the scan cannot run. Nothing was deleted.';
      default:
        return 'The scan could not be started. Nothing was deleted.';
    }
  }

  /**
   * @param {Object} outcome
   * @returns {void}
   */
  function handleScanOutcome(outcome) {
    scanInProgress = false;
    updateScanButton();

    const result = outcome && typeof outcome === 'object' ? outcome : {};

    if (result.reason === 'scan-completed') {
      // A fresh scan replaces every previous result and closes any confirmation left open.
      confirmationOpen = false;
      lastScanPayload = normalizeScanPayload(result.result);
      renderScanView();
    } else {
      clearScanResults();
    }

    let message = describeOutcome(result);

    // Host access was obtained but could not be handed back: say so instead of leaving the user
    // believing the temporary grant is gone.
    if (result.granted === true && result.revoked !== true) {
      message += ' The temporary access to the scanned sites could not be removed.';
    }

    setScanStatus(message);
  }

  /**
   * `withScanHostPermissions` is documented never to reject; this is the guard for a future bug so
   * a scan can never end with a stuck button and no explanation.
   * @returns {void}
   */
  function handleScanFailure() {
    scanInProgress = false;
    updateScanButton();
    clearScanResults();
    setScanStatus('The scan ended unexpectedly. Nothing was deleted.');
  }

  /**
   * Start a scan. Deliberately NOT an async function: see the comment at the call below.
   * @returns {void}
   */
  function handleScanClick() {
    if (scanInProgress || deletionInProgress || !proUnlocked) {
      return;
    }

    const targets = getBookmarks();

    if (!Array.isArray(targets) || targets.length === 0) {
      setScanStatus('There are no bookmarks to scan. Nothing was deleted.');
      return;
    }

    scanInProgress = true;
    updateScanButton();

    // A new scan makes every previous result stale, and an open confirmation would describe a scan
    // that no longer exists.
    clearScanResults();

    // USER GESTURE — DO NOT ADD AN `await` ABOVE THIS LINE.
    //
    // `chrome.permissions.request()` only works inside a user gesture, and the gesture does not
    // survive an `await`: awaiting anything first pops this click off the stack before Chrome sees
    // the request, and Chrome then refuses it without ever showing a prompt. `withScanHostPermissions`
    // issues `request()` synchronously as its first API call, so it has to be reached on the same
    // tick as the click. Everything above this line is synchronous for that reason, and this
    // handler must stay a plain function — an `async` one would already yield before we get here.
    //
    // `fetch` is wrapped instead of passed bare: an unbound global `fetch` loses its `this` and
    // throws an illegal-invocation error.
    const pending = withScanHostPermissions(() => scanBookmarks(targets, {
      fetchImpl: (input, init) => fetch(input, init),
      onProgress: handleScanProgress
    }));

    setScanStatus(`Scanning… 0 of ${targets.length}`);

    pending.then(handleScanOutcome, handleScanFailure);
  }

  /**
   * Store the pasted token, then let `isPro()` decide whether anything was unlocked.
   * The token is never logged, never placed in a message and never written to the DOM as text.
   * @param {Event} event
   * @returns {Promise<void>}
   */
  async function handleActivationSubmit(event) {
    event.preventDefault();

    if (!licenseInput) {
      return;
    }

    const token = licenseInput.value.trim();

    if (token === '') {
      setActivationMessage('Enter a license key before activating.');
      return;
    }

    setActivationMessage('');

    try {
      await writeLicenseToken(token);
    } catch {
      setActivationMessage('The license key could not be saved, so nothing changed.');
      return;
    }

    licenseInput.value = '';
    await renderScanSection();

    setActivationMessage(
      proUnlocked
        ? 'License accepted. Pro is unlocked.'
        : 'That key was stored, but it is not a valid license, so Pro stays locked.'
    );
  }

  if (scanBtn) {
    scanBtn.addEventListener('click', handleScanClick);
  }

  if (activationForm) {
    activationForm.addEventListener('submit', handleActivationSubmit);
  }

  renderScanSection();
}

document.addEventListener('DOMContentLoaded', async () => {
  const searchInput = document.getElementById('sidepanelSearchInput');
  const searchBtn = document.getElementById('sidepanelSearchBtn');
  const resultsContainer = document.getElementById('sidepanelResults');

  let bookmarks = [];
  let fuseIndex = null;

  try {
    console.log('Loading bookmarks in side panel...');
    bookmarks = await fetchBookmarks();
    console.log('Bookmarks loaded:', bookmarks.length);

    fuseIndex = createSearchIndex(bookmarks);
    renderResults(bookmarks, resultsContainer, {
      hasBookmarks: bookmarks.length > 0,
      emptyStateTips: EMPTY_STATE_TIPS
    });
    console.log('Results displayed');
  } catch (error) {
    console.error('Error loading bookmarks:', error);
    if (resultsContainer) {
      resultsContainer.innerHTML = '<div class="error">Error: ' + (error.message || String(error)) + '</div>';
    }
  }

  const handleSearch = () => {
    const query = searchInput ? searchInput.value : '';
    const results = fuseIndex
      ? searchBookmarks(fuseIndex, query)
      : [];
    renderResults(results, resultsContainer, {
      hasBookmarks: bookmarks.length > 0,
      emptyStateTips: EMPTY_STATE_TIPS
    });
  };

  if (searchBtn) {
    searchBtn.addEventListener('click', handleSearch);
  }

  if (searchInput) {
    searchInput.addEventListener('input', handleSearch);
  }

  initScanSection({
    getBookmarks: () => bookmarks,
    reloadBookmarks: async () => {
      bookmarks = await fetchBookmarks();
      fuseIndex = createSearchIndex(bookmarks);
      handleSearch();
    }
  });

  initPolicyLinks();
  initScanBuyLink();
});
