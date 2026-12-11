/**
 * SmartMarker - Pro gate
 *
 * MV3 forbids remote code, so the Pro features ship inside the package and are unlocked by a
 * license. This module is the single place that answers "is this user Pro?".
 *
 * D2 resolved the mechanism as signed offline keys: the entitlement source of truth is the Ed25519
 * signature over the token payload, not a stored boolean. This module therefore reads the stored
 * token, delegates every check to `verifyLicenseToken` in `license.js`, and stores nothing but the
 * token itself and the highest `iat` already verified.
 *
 * Storage shape: `chrome.storage.local` holds the raw token under `license` and the clock guard
 * under `licenseHighestIat`. The boolean `pro` flag written by V3-08 is gone. No migration is
 * needed: that flag was never shipped to a user, so there is no stored boolean anywhere to migrate.
 *
 * Both keys live in `chrome.storage.local` and never in `chrome.storage.sync`: a license and a
 * clock guard that sync across machines would let one machine's clock drag the guard down.
 *
 * Every failure mode resolves to `false`: the extension must stay fully functional for users who
 * never pay, and a broken gate must degrade to the free tier rather than throw.
 */

import { verifyLicenseToken } from './license.js';

/** Key under which the raw license token is stored in `chrome.storage.local`. */
const LICENSE_KEY = 'license';

/** Key under which the highest already-verified `iat` is stored in `chrome.storage.local`. */
const HIGHEST_IAT_KEY = 'licenseHighestIat';

/**
 * Public half of the Ed25519 key pair that signs license tokens, base64url encoded raw bytes.
 *
 * THIS IS A PLACEHOLDER, NOT A KEY. Replace it with the real public key before shipping; the
 * private half must never be in this repository, in any form. Until it is replaced, every token
 * fails verification and the gate stays closed, which is the safe default.
 */
const PUBLIC_KEY_PLACEHOLDER = 'REPLACE_WITH_THE_ED25519_PUBLIC_KEY_BASE64URL';

/** Product id every token for this extension must carry. */
const PRODUCT_ID = 'smart-marker-pro';

/**
 * Revoked order ids, shipped with the extension and therefore only as fresh as the last update.
 *
 * Empty today: there is nothing to revoke yet. Revocation travels with extension updates, which is
 * a known and accepted consequence of an offline license (D2).
 */
const REVOKED_ORDER_IDS = Object.freeze([]);

/**
 * Current time in seconds.
 *
 * @returns {number}
 */
function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

/**
 * Default reader: fetch the stored token and the stored clock guard from `chrome.storage.local`.
 *
 * Rejects instead of resolving when storage is unusable, so that `isPro` has a single place to
 * decide what an unusable storage means (always `false`).
 *
 * @returns {Promise<{token: *, highestIat: *}>} the raw stored values, whatever their type
 */
function readStateFromChromeStorage() {
  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      reject(new Error('chrome.storage.local is not available'));
      return;
    }

    chrome.storage.local.get([LICENSE_KEY, HIGHEST_IAT_KEY], (items) => {
      const lastError = chrome.runtime && chrome.runtime.lastError;

      if (lastError) {
        reject(new Error(lastError.message || 'Could not read chrome.storage.local'));
        return;
      }

      resolve({
        token: items ? items[LICENSE_KEY] : undefined,
        highestIat: items ? items[HIGHEST_IAT_KEY] : undefined
      });
    });
  });
}

/**
 * Default writer: persist a new highest verified `iat` in `chrome.storage.local`.
 *
 * @param {number} iat
 * @returns {Promise<void>}
 */
function writeHighestIatToChromeStorage(iat) {
  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      reject(new Error('chrome.storage.local is not available'));
      return;
    }

    chrome.storage.local.set({ [HIGHEST_IAT_KEY]: iat }, () => {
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
 * Whether the current user has Pro unlocked.
 *
 * This is the only interface consumers depend on. Callers use it as `await isPro()`; a later
 * change to the license mechanism can replace everything behind it without any caller changing.
 *
 * The optional parameter exists purely so the module is testable under `node --test`, where no
 * `chrome` global exists: tests inject a storage reader, a storage writer and the verifier
 * parameters. It is not a second public function and it does not widen the contract for callers.
 *
 * @param {Object} [overrides] test-only injection points
 * @param {() => Promise<{token: *, highestIat: *}>} [overrides.readState]
 * @param {(iat: number) => Promise<void>} [overrides.writeHighestIat]
 * @param {string} [overrides.publicKey]
 * @param {string} [overrides.productId]
 * @param {Array<string>} [overrides.blocklist]
 * @param {number} [overrides.now]
 * @returns {Promise<boolean>} `true` only when a stored token passes every verification rule
 */
export async function isPro(overrides = {}) {
  try {
    const {
      readState = readStateFromChromeStorage,
      writeHighestIat = writeHighestIatToChromeStorage,
      publicKey = PUBLIC_KEY_PLACEHOLDER,
      productId = PRODUCT_ID,
      blocklist = REVOKED_ORDER_IDS,
      now = nowSeconds()
    } = overrides || {};

    if (typeof readState !== 'function' || typeof writeHighestIat !== 'function') {
      return false;
    }

    const state = await readState();
    const stored = state && typeof state === 'object' ? state : {};
    const highestIat = stored.highestIat;

    const result = await verifyLicenseToken(stored.token, {
      publicKey,
      productId,
      blocklist,
      now,
      highestVerifiedIat: highestIat
    });

    if (!result.ok) {
      return false;
    }

    // The guard is raised only after an accepted verification, and only upwards: a lower `iat`
    // must never lower a guard that a newer token already raised.
    if (highestIat === undefined || result.iat > highestIat) {
      try {
        await writeHighestIat(result.iat);
      } catch {
        // The entitlement is the signature, not the guard. A storage write that fails after an
        // accepted verification must not revoke Pro; it only leaves the rollback guard weaker.
      }
    }

    return true;
  } catch {
    // Fail closed on Pro, never on the free path.
    return false;
  }
}
