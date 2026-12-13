/**
 * SmartMarker - Scan host permissions
 *
 * The dead-link scanner needs host access, but the extension must not hold it at install time: a
 * bookmark scanner that can read every page the user visits would be a permanent, invisible
 * privilege. So the host patterns live in `optional_host_permissions` and are granted for the
 * duration of a single scan.
 *
 * This module owns that grant-and-revoke lifecycle. Callers never request and never revoke: they
 * hand over the scan callback and get a plain outcome object back. A lifecycle that has to be
 * remembered by hand will eventually be forgotten, and forgotten revokes are exactly the leak this
 * design exists to prevent.
 *
 * Every failure mode degrades to "no host access": a missing API, a denied request, a rejected
 * request, a scan that throws and a revoke that fails all resolve to an outcome object. Nothing
 * here throws into the UI, because a permission problem must never break the extension.
 */

/**
 * Host patterns the scanner needs, and the exact patterns declared in `optional_host_permissions`.
 *
 * Exported so the manifest and the runtime request can be checked against each other by a test;
 * the array is frozen so no caller can widen the requested access by mutating it.
 */
export const SCAN_HOST_ORIGINS = Object.freeze(['http://*/*', 'https://*/*']);

/**
 * Build the permissions payload sent to `chrome.permissions`.
 *
 * A fresh object per call: the payload is handed to a Chrome API and must not be shared mutable
 * state.
 *
 * @returns {{origins: string[]}}
 */
function scanHostPermissions() {
  return { origins: [...SCAN_HOST_ORIGINS] };
}

/**
 * Default permissions API: `chrome.permissions` from the extension global.
 *
 * Mirrors how `src/shared/pro.js` injects its storage reader: the module itself never touches a
 * `chrome` global at import time, so it runs under `node --test`, and the parameter exists only so
 * tests can inject a stub.
 *
 * @returns {Object|null} the Chrome permissions API, or `null` when it is not usable
 */
function chromePermissions() {
  if (typeof chrome === 'undefined' || !chrome.permissions) {
    return null;
  }

  return chrome.permissions;
}

/**
 * Build an outcome object. Every path out of the lifecycle returns one of these.
 *
 * @param {Object} fields
 * @param {boolean} fields.granted whether host access was obtained
 * @param {string} fields.reason why the lifecycle ended
 * @param {boolean} [fields.revoked] whether the host permissions were revoked again
 * @param {*} [fields.result] value the scan callback resolved with
 * @param {*} [fields.error] failure detail, when something failed
 * @returns {{granted: boolean, revoked: boolean, reason: string, result: *, error: *}}
 */
function outcome(fields) {
  return {
    granted: false,
    revoked: false,
    reason: 'request-failed',
    result: undefined,
    error: undefined,
    ...fields
  };
}

/**
 * Revoke the scan host permissions.
 *
 * Never throws: a revoke that fails must not turn a completed scan into an error. It is reported
 * through the returned boolean, so the caller can tell the user that access could not be removed.
 *
 * @param {Object} api permissions API
 * @returns {Promise<boolean>} `true` only when the API confirms the removal
 */
async function revoke(api) {
  if (typeof api.remove !== 'function') {
    return false;
  }

  try {
    const removed = await api.remove(scanHostPermissions());

    return removed === true;
  } catch {
    return false;
  }
}

/**
 * Wait for the request, then run the scan only when host access was actually granted.
 *
 * Never throws: the request outcome and the scan outcome are both folded into a result object.
 *
 * @param {Promise<*>} requestPromise the already-issued permission request
 * @param {Function} runScan the scan callback
 * @returns {Promise<Object>} outcome without the `revoked` flag, which the caller adds
 */
async function runWithAccess(requestPromise, runScan) {
  let granted;

  try {
    granted = await requestPromise;
  } catch (error) {
    return outcome({ reason: 'request-failed', error });
  }

  // Strict comparison: only an explicit `true` from Chrome means the hosts are reachable.
  if (granted !== true) {
    return outcome({ reason: 'denied' });
  }

  try {
    const result = await runScan();

    return outcome({ granted: true, reason: 'scan-completed', result });
  } catch (error) {
    return outcome({ granted: true, reason: 'scan-failed', error });
  }
}

/**
 * Run a scan with temporary host access, then give the access back.
 *
 * `chrome.permissions.request()` only works inside a user gesture — a click or key press — and the
 * gesture does not survive an `await`. So `request()` is issued synchronously, as the first thing
 * this function does, with no `await` and no promise work before it: the caller's click handler
 * must still be on the stack when Chrome receives the call. Awaiting the *result* afterwards is
 * fine; awaiting anything *before* the call is what breaks the gesture.
 *
 * That is also why there is no `permissions.contains()` pre-check: it would have to be awaited
 * before `request()` and would drop the gesture. It is not needed — Chrome resolves `request()`
 * with `true` and shows no prompt when the permissions are already granted.
 *
 * The revoke runs in a `finally`, so it happens whether the scan resolves, throws, or the request
 * itself failed after partially granting access. The caller cannot forget it, because the caller
 * never does it.
 *
 * The helper never rejects. `outcome.granted` tells the caller whether the scan ran; `reason` is
 * one of `scan-completed`, `scan-failed`, `denied`, `request-failed`, `api-unavailable` or
 * `invalid-callback`.
 *
 * @param {Function} runScan scan callback; runs only when host access was granted
 * @param {Object} [permissionsApi] permissions API; defaults to `chrome.permissions`
 * @returns {Promise<{granted: boolean, revoked: boolean, reason: string, result: *, error: *}>}
 */
export function withScanHostPermissions(runScan, permissionsApi = chromePermissions()) {
  if (typeof runScan !== 'function') {
    return Promise.resolve(outcome({ reason: 'invalid-callback' }));
  }

  const api = permissionsApi && typeof permissionsApi === 'object' ? permissionsApi : null;

  if (!api || typeof api.request !== 'function') {
    return Promise.resolve(outcome({ reason: 'api-unavailable' }));
  }

  let pending;

  try {
    // Synchronous on purpose — see the user-gesture note above. Do not move this behind an await.
    pending = api.request(scanHostPermissions());
  } catch (error) {
    return Promise.resolve(outcome({ reason: 'request-failed', error }));
  }

  if (!pending || typeof pending.then !== 'function') {
    return Promise.resolve(
      outcome({ reason: 'request-failed', error: new Error('permissions.request returned no promise') })
    );
  }

  return runLifecycle(pending, runScan, api);
}

/**
 * Await the request, run the scan, and always revoke afterwards.
 *
 * @param {Promise<*>} pending the already-issued permission request
 * @param {Function} runScan the scan callback
 * @param {Object} api permissions API
 * @returns {Promise<Object>} the final outcome
 */
async function runLifecycle(pending, runScan, api) {
  let result;

  try {
    result = await runWithAccess(pending, runScan);
  } catch (error) {
    // `runWithAccess` is written not to throw. This is a guard so that a future bug still ends in
    // "no host access" instead of an exception reaching the UI.
    result = outcome({ reason: 'request-failed', error });
  } finally {
    result.revoked = await revoke(api);
  }

  return result;
}
