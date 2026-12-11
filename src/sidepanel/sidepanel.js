// @ts-check

// SmartMarker Side Panel Logic
import { fetchBookmarks, createSearchIndex, searchBookmarks } from '../shared/bookmarks.js';
import { renderResults } from '../shared/results.js';
import { isPro } from '../shared/pro.js';
import { withScanHostPermissions } from '../shared/scan-permissions.js';
import { scanBookmarks } from '../shared/scanner.js';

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
 * @param {string} label
 * @param {number} count
 * @param {string} note
 * @param {Array<Object>} items
 * @returns {HTMLElement}
 */
function createScanBucket(label, count, note, items) {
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

    items.forEach(result => {
      list.appendChild(createScanItem(result));
    });

    bucket.appendChild(list);
  }

  return bucket;
}

/**
 * Render the three buckets of a completed scan.
 *
 * Only `dead` and `unverifiable` are listed; `ok` is a count, because rendering every working
 * bookmark would bury the handful of rows the user actually came to read.
 *
 * @param {HTMLElement} container
 * @param {*} scanResult value `scanBookmarks` resolved with
 * @returns {void}
 */
function renderScanResults(container, scanResult) {
  if (!container) {
    return;
  }

  const payload = scanResult && typeof scanResult === 'object' ? scanResult : {};
  const results = Array.isArray(payload.results) ? payload.results : [];
  const counts = payload.counts && typeof payload.counts === 'object'
    ? payload.counts
    : { total: results.length, ok: 0, dead: 0, unverifiable: 0 };

  const dead = results.filter(result => result && result.bucket === 'dead');
  const unverifiable = results.filter(result => result && result.bucket === 'unverifiable');

  container.replaceChildren(
    createScanBucket(
      'Dead links',
      Number(counts.dead) || 0,
      'The server answered that the page is gone. Nothing is removed automatically.',
      dead
    ),
    createScanBucket(
      'Unverifiable',
      Number(counts.unverifiable) || 0,
      'Shown for information only: the answer was not strong enough to call the link dead.',
      unverifiable
    ),
    createScanBucket(
      'OK',
      Number(counts.ok) || 0,
      'Links that answered normally. They are counted, not listed.',
      []
    )
  );

  container.hidden = false;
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
 * Wire the dead-link scan section.
 *
 * @param {() => Array<Object>} getBookmarks the bookmarks the panel already loaded
 * @returns {void}
 */
function initScanSection(getBookmarks) {
  const scanBtn = document.getElementById('sidepanelScanBtn');
  const gateEl = document.getElementById('sidepanelScanGate');
  const activationForm = document.getElementById('sidepanelActivationForm');
  const licenseInput = document.getElementById('sidepanelLicenseInput');
  const activationMessageEl = document.getElementById('sidepanelActivationMessage');
  const scanStatusEl = document.getElementById('sidepanelScanStatus');
  const scanResultsEl = document.getElementById('sidepanelScanResults');

  let proUnlocked = false;
  let scanInProgress = false;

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
   * @returns {void}
   */
  function clearScanResults() {
    if (scanResultsEl) {
      scanResultsEl.replaceChildren();
      scanResultsEl.hidden = true;
    }
  }

  /**
   * The button is disabled for two independent reasons: the gate is closed, or a scan is running.
   * @returns {void}
   */
  function updateScanButton() {
    if (scanBtn) {
      scanBtn.disabled = !proUnlocked || scanInProgress;
    }
  }

  /**
   * Re-evaluate the gate and re-render the section for the current entitlement.
   * @returns {Promise<void>}
   */
  async function renderScanSection() {
    proUnlocked = await isPro();

    if (gateEl) {
      gateEl.textContent = proUnlocked ? '' : SCAN_GATE_COPY;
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
      renderScanResults(scanResultsEl, result.result);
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
    if (scanInProgress || !proUnlocked) {
      return;
    }

    const targets = getBookmarks();

    if (!Array.isArray(targets) || targets.length === 0) {
      setScanStatus('There are no bookmarks to scan. Nothing was deleted.');
      return;
    }

    scanInProgress = true;
    updateScanButton();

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

  initScanSection(() => bookmarks);
});
