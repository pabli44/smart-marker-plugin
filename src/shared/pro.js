/**
 * SmartMarker - Pro gate
 *
 * MV3 forbids remote code, so the Pro features ship inside the package and are unlocked by a flag.
 * This module is the single place that answers "is this user Pro?". The license provider is not
 * decided yet (D2), so nothing here talks to a network: the flag is read from `chrome.storage.local`
 * and only the literal boolean `true` unlocks Pro.
 *
 * Every failure mode resolves to `false`: the extension must stay fully functional for users who
 * never pay, and a broken gate must degrade to the free tier rather than throw.
 */

/**
 * Key under which the Pro flag is stored in `chrome.storage.local`.
 * Not exported: the flag is an implementation detail of this module.
 */
const PRO_FLAG_KEY = 'pro';

/**
 * Default reader: fetch the raw Pro flag from `chrome.storage.local`.
 *
 * Rejects instead of resolving when storage is unusable, so that `isPro` has a single place to
 * decide what an unusable storage means (always `false`).
 *
 * @returns {Promise<*>} the raw stored value, whatever its type
 */
function readFlagFromChromeStorage() {
  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      reject(new Error('chrome.storage.local is not available'));
      return;
    }

    chrome.storage.local.get([PRO_FLAG_KEY], (items) => {
      const lastError = chrome.runtime && chrome.runtime.lastError;

      if (lastError) {
        reject(new Error(lastError.message || 'Could not read chrome.storage.local'));
        return;
      }

      resolve(items ? items[PRO_FLAG_KEY] : undefined);
    });
  });
}

/**
 * Whether the current user has Pro unlocked.
 *
 * This is the only interface consumers depend on, so a later provider swap (D2) can replace the
 * reader without any caller changing. Callers use it as `await isPro()`.
 *
 * The optional parameter exists purely so the module is testable under `node --test`, where no
 * `chrome` global exists: tests inject a reader, production passes nothing and gets the
 * `chrome.storage.local` reader. It is not a second public function and it does not widen the
 * contract for callers.
 *
 * @param {() => Promise<*>} [readFlag] reads the raw stored flag; defaults to the storage reader
 * @returns {Promise<boolean>} `true` only when the stored flag is the boolean `true`
 */
export async function isPro(readFlag = readFlagFromChromeStorage) {
  try {
    if (typeof readFlag !== 'function') {
      return false;
    }

    const flag = await readFlag();

    // Strict comparison on purpose: a truthy string, number or object is not a valid flag and must
    // not unlock Pro.
    return flag === true;
  } catch {
    // Fail closed on Pro, never on the free path.
    return false;
  }
}
