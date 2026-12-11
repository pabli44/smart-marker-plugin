/**
 * SmartMarker - Dead-link scanner engine
 *
 * Pure classification logic for the Pro dead-link scanner. This module knows nothing about Chrome,
 * the DOM or storage: the fetch implementation, the clock and the politeness delay are injected, so
 * the whole engine runs under `node --test` without a network or a real timer.
 *
 * The engine classifies and reports. It never deletes a bookmark, never writes to storage and never
 * mutates the input: every destructive action is proposed and explicitly confirmed by the user
 * (V3-11). Ambiguity always resolves to `unverifiable`, never to `dead`, because a conservative
 * engine must not propose deletion on a signal it cannot trust.
 *
 * Buckets:
 * - `ok`           HTTP 2xx or 3xx.
 * - `dead`         HTTP 404 or 410. Nothing else.
 * - `unverifiable` everything else: other statuses, network errors, timeouts, unsupported schemes,
 *                  malformed or missing URLs.
 */

/**
 * Maximum number of requests in flight across the whole scan.
 *
 * Six is enough to keep a few hundred bookmarks moving without hammering the network; it matches
 * what browsers already allow per origin, so the engine adds no pressure of its own.
 */
export const DEFAULT_CONCURRENCY = 6;

/**
 * Delay between two consecutive requests to the same host.
 *
 * 250 ms is short enough not to dominate a scan and long enough not to look like a crawler to a
 * small server.
 */
export const DEFAULT_HOST_DELAY_MS = 250;

/**
 * Per-request timeout.
 *
 * 10 s is generous for a slow server and short enough that a host which never answers cannot stall
 * the scan.
 */
export const DEFAULT_TIMEOUT_MS = 10000;

/**
 * Statuses on a `HEAD` that mean "this method is not usable here, ask again with `GET`".
 * Any other status is final: a retry on an ambiguous answer only adds load.
 */
const RETRY_WITH_GET = new Set([400, 405, 501]);

/**
 * Default clock. Only used when the caller injects nothing; the tests always inject a fake.
 */
const defaultTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: handle => clearTimeout(handle)
};

/**
 * Default politeness delay, built on the real clock.
 * @param {number} ms
 * @returns {Promise<void>}
 */
function defaultSleep(ms) {
  return new Promise(resolve => {
    setTimeout(resolve, ms);
  });
}

/**
 * Classify an HTTP status code.
 *
 * @param {number} status
 * @returns {{bucket: 'ok'|'dead'|'unverifiable', reason: string}}
 */
export function classifyStatus(status) {
  if (status >= 200 && status < 400) {
    return { bucket: 'ok', reason: `http-${status}` };
  }

  // Deliberately narrow: 404 (not found) and 410 (gone) are the only signals strong enough to
  // justify proposing a deletion.
  if (status === 404 || status === 410) {
    return { bucket: 'dead', reason: `http-${status}` };
  }

  return { bucket: 'unverifiable', reason: `http-${status}` };
}

/**
 * Normalize a positive integer option, falling back to the default.
 * @param {*} value
 * @param {number} fallback
 * @returns {number}
 */
function positiveInteger(value, fallback) {
  const number = Number(value);

  if (!Number.isInteger(number) || number < 1) {
    return fallback;
  }

  return number;
}

/**
 * Normalize a non-negative delay option, falling back to the default.
 * @param {*} value
 * @param {number} fallback
 * @returns {number}
 */
function nonNegativeNumber(value, fallback) {
  const number = Number(value);

  if (!Number.isFinite(number) || number < 0) {
    return fallback;
  }

  return number;
}

/**
 * Read a numeric status out of a response-like object.
 * @param {*} response
 * @returns {number|null} the status, or `null` when there is none to read
 */
function readStatus(response) {
  if (!response || typeof response !== 'object') {
    return null;
  }

  return typeof response.status === 'number' && Number.isFinite(response.status)
    ? response.status
    : null;
}

/**
 * Scan a list of bookmarks and classify every URL.
 *
 * The engine never throws: a malformed URL, a missing `url`, a non-object entry, a fetch
 * implementation that throws or rejects and a broken progress observer all end in a classified
 * result instead of an exception.
 *
 * @param {Array<{id?: string, title?: string, url?: string}>} bookmarks read-only input
 * @param {Object} [options]
 * @param {Function} [options.fetchImpl] `fetch`-compatible implementation; required for any real probe
 * @param {(ms: number) => Promise<void>} [options.sleep] politeness delay; defaults to the real clock
 * @param {{setTimeout: Function, clearTimeout: Function}} [options.timers] clock used for the timeout
 * @param {number} [options.concurrency] global in-flight limit
 * @param {number} [options.hostDelayMs] delay between two requests to the same host
 * @param {number} [options.timeoutMs] per-request timeout
 * @param {(event: {completed: number, total: number, result: Object}) => void} [options.onProgress]
 * @returns {Promise<{results: Array<Object>, counts: {total: number, ok: number, dead: number, unverifiable: number}}>}
 */
export async function scanBookmarks(bookmarks, options = {}) {
  const settings = options && typeof options === 'object' ? options : {};
  const {
    fetchImpl,
    sleep = defaultSleep,
    timers = defaultTimers,
    onProgress
  } = settings;

  const concurrency = positiveInteger(settings.concurrency, DEFAULT_CONCURRENCY);
  const hostDelayMs = nonNegativeNumber(settings.hostDelayMs, DEFAULT_HOST_DELAY_MS);
  const timeoutMs = positiveInteger(settings.timeoutMs, DEFAULT_TIMEOUT_MS);

  const list = Array.isArray(bookmarks) ? bookmarks : [];
  const total = list.length;
  const results = new Array(total);
  const hostTails = new Map();
  let nextIndex = 0;
  let completed = 0;

  /**
   * Report progress to the caller. A broken observer must not break the scan.
   * @param {Object} result
   */
  function report(result) {
    if (typeof onProgress !== 'function') {
      return;
    }

    try {
      onProgress({ completed, total, result });
    } catch {
      // An observer that throws is the observer's problem, not the scan's.
    }
  }

  /**
   * Issue one request with a timeout. Never rejects.
   * @param {string} url
   * @param {'HEAD'|'GET'} method
   * @returns {Promise<{outcome: 'response'|'timeout'|'error', response?: *}>}
   */
  function request(url, method) {
    const controller = new AbortController();

    return new Promise(resolve => {
      let finished = false;
      let timedOut = false;
      let handle;

      const finish = outcome => {
        if (finished) {
          return;
        }

        finished = true;

        if (handle !== undefined) {
          timers.clearTimeout(handle);
        }

        resolve(outcome);
      };

      handle = timers.setTimeout(() => {
        timedOut = true;

        try {
          controller.abort();
        } catch {
          // An AbortController that refuses to abort cannot be helped; the timeout still stands.
        }

        finish({ outcome: 'timeout' });
      }, timeoutMs);

      let pending;

      try {
        pending = Promise.resolve(fetchImpl(url, { method, signal: controller.signal }));
      } catch (error) {
        finish({ outcome: 'error', error });
        return;
      }

      pending.then(
        response => finish({ outcome: 'response', response }),
        error => finish(timedOut ? { outcome: 'timeout' } : { outcome: 'error', error })
      );
    });
  }

  /**
   * Turn one settled request into a partial result.
   * @param {Object} base
   * @param {{outcome: string, response?: *}} attempt
   * @param {'HEAD'|'GET'} method
   * @param {number} attempts
   * @returns {Object|null} `null` when the attempt carries a status worth retrying
   */
  function settle(base, attempt, method, attempts) {
    if (attempt.outcome === 'response') {
      const status = readStatus(attempt.response);

      if (status === null) {
        return { ...base, bucket: 'unverifiable', reason: 'invalid-response', status: null, method, attempts };
      }

      if (method === 'HEAD' && RETRY_WITH_GET.has(status)) {
        return null;
      }

      const { bucket, reason } = classifyStatus(status);

      return { ...base, bucket, reason, status, method, attempts };
    }

    return {
      ...base,
      bucket: 'unverifiable',
      reason: attempt.outcome === 'timeout' ? 'timeout' : 'network-error',
      status: null,
      method,
      attempts
    };
  }

  /**
   * Probe one http(s) URL: `HEAD` first, one `GET` retry when the method itself is refused.
   * @param {string} url
   * @param {Object} base
   * @returns {Promise<Object>}
   */
  async function probe(url, base) {
    const head = settle(base, await request(url, 'HEAD'), 'HEAD', 1);

    if (head) {
      return head;
    }

    return settle(base, await request(url, 'GET'), 'GET', 2);
  }

  /**
   * Classify a single bookmark.
   * @param {*} bookmark
   * @param {number} index
   * @returns {Promise<Object>}
   */
  async function classifyBookmark(bookmark, index) {
    const source = bookmark && typeof bookmark === 'object' ? bookmark : {};
    const rawUrl = source.url;
    const base = {
      index,
      id: source.id ?? null,
      title: source.title ?? null,
      url: typeof rawUrl === 'string' ? rawUrl : null,
      bucket: 'unverifiable',
      reason: 'missing-url',
      status: null,
      method: null,
      attempts: 0
    };

    if (typeof rawUrl !== 'string' || rawUrl.trim() === '') {
      return base;
    }

    let parsed;

    try {
      parsed = new URL(rawUrl);
    } catch {
      return { ...base, reason: 'invalid-url' };
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ...base, reason: 'unsupported-scheme' };
    }

    if (typeof fetchImpl !== 'function') {
      return { ...base, reason: 'fetch-unavailable' };
    }

    const host = parsed.host.toLowerCase();
    const previous = hostTails.get(host);

    // One in-flight request per host: the next bookmark waits for the tail of the previous one and
    // then waits out the politeness delay.
    const run = (async () => {
      if (previous) {
        await previous;

        if (hostDelayMs > 0) {
          await sleep(hostDelayMs);
        }
      }

      return probe(rawUrl, base);
    })();

    hostTails.set(host, run.catch(() => undefined));

    return run;
  }

  /**
   * Pull bookmarks off the shared cursor until it is exhausted.
   * @returns {Promise<void>}
   */
  async function worker() {
    while (nextIndex < total) {
      const index = nextIndex;
      nextIndex += 1;

      const result = await classifyBookmark(list[index], index);
      results[index] = result;
      completed += 1;
      report(result);
    }
  }

  const workers = [];

  for (let slot = 0; slot < Math.min(concurrency, total); slot++) {
    workers.push(worker());
  }

  await Promise.all(workers);

  const counts = { total, ok: 0, dead: 0, unverifiable: 0 };

  results.forEach(result => {
    counts[result.bucket] += 1;
  });

  return { results, counts };
}
