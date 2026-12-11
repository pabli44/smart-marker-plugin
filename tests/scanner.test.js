import test from 'node:test';
import assert from 'node:assert/strict';

import {
  scanBookmarks,
  classifyStatus,
  DEFAULT_CONCURRENCY,
  DEFAULT_HOST_DELAY_MS,
  DEFAULT_TIMEOUT_MS
} from '../src/shared/scanner.js';

/**
 * Minimal Response stand-in: the engine only reads `status`.
 * @param {number} status
 * @returns {{status: number, ok: boolean}}
 */
function response(status) {
  return { status, ok: status >= 200 && status < 300 };
}

/**
 * Builds a fetch stub that records every call and delegates the result to `handler`.
 * @param {(call: {url: string, method: string, signal: AbortSignal}, calls: Array<Object>) => *} handler
 * @returns {{fetchImpl: Function, calls: Array<{url: string, method: string, signal: AbortSignal}>}}
 */
function createStubFetch(handler) {
  const calls = [];

  const fetchImpl = (url, init = {}) => {
    const call = { url, method: init.method, signal: init.signal };
    calls.push(call);
    return handler(call, calls);
  };

  return { fetchImpl, calls };
}

/**
 * Fetch stub answering with a fixed status per method, e.g. `{ HEAD: 405, GET: 200 }`.
 * @param {Object<string, number>} statusByMethod
 * @returns {{fetchImpl: Function, calls: Array<Object>}}
 */
function createStatusFetch(statusByMethod) {
  return createStubFetch(call => response(statusByMethod[call.method]));
}

/**
 * A promise plus its settlement functions.
 * @returns {{promise: Promise<*>, resolve: Function, reject: Function}}
 */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

/**
 * Yields to the microtask queue until `predicate` holds. Microtasks only: no timers, no I/O.
 * @param {() => boolean} predicate
 * @param {string} label used in the failure message
 * @returns {Promise<void>}
 */
async function waitFor(predicate, label) {
  for (let tick = 0; tick < 5000; tick++) {
    if (predicate()) {
      return;
    }
    await Promise.resolve();
  }

  throw new Error(`condition never became true: ${label}`);
}

/**
 * Fake `setTimeout`/`clearTimeout` pair. Nothing fires unless the test asks for it, so the suite
 * never waits on wall-clock time.
 */
function createFakeTimers() {
  const scheduled = [];

  return {
    setTimeout(callback, ms) {
      const entry = { callback, ms, cleared: false, fired: false };
      scheduled.push(entry);
      return entry;
    },
    clearTimeout(handle) {
      if (handle) {
        handle.cleared = true;
      }
    },
    fireAll() {
      scheduled
        .filter(entry => !entry.cleared && !entry.fired)
        .forEach(entry => {
          entry.fired = true;
          entry.callback();
        });
    },
    get pending() {
      return scheduled.filter(entry => !entry.cleared && !entry.fired);
    },
    get delays() {
      return scheduled.map(entry => entry.ms);
    }
  };
}

/**
 * Fake sleep that records the requested delay and resolves immediately.
 */
function createFakeSleep() {
  const delays = [];

  return {
    sleep: async ms => {
      delays.push(ms);
    },
    delays
  };
}

/**
 * Runs a scan with fake timers and a fake sleep so no real timer is ever armed.
 * @param {Array<Object>} bookmarks
 * @param {Object} [options]
 * @returns {Promise<Object>} the scan outcome
 */
function scan(bookmarks, options = {}) {
  const timers = createFakeTimers();
  const { sleep } = createFakeSleep();

  return scanBookmarks(bookmarks, { timers, sleep, ...options });
}

/**
 * Extracts the single result of a one-bookmark scan.
 * @param {Object} outcome
 * @returns {Object}
 */
function onlyResult(outcome) {
  assert.equal(outcome.results.length, 1);
  return outcome.results[0];
}

test('the exported defaults are positive numbers', () => {
  assert.ok(Number.isInteger(DEFAULT_CONCURRENCY) && DEFAULT_CONCURRENCY > 0);
  assert.ok(Number.isFinite(DEFAULT_HOST_DELAY_MS) && DEFAULT_HOST_DELAY_MS > 0);
  assert.ok(Number.isFinite(DEFAULT_TIMEOUT_MS) && DEFAULT_TIMEOUT_MS > 0);
});

test('classifyStatus maps 2xx and 3xx to ok', () => {
  [200, 201, 204, 299, 301, 302, 304, 399].forEach(status => {
    assert.deepEqual(classifyStatus(status), { bucket: 'ok', reason: `http-${status}` });
  });
});

test('classifyStatus maps only 404 and 410 to dead', () => {
  assert.deepEqual(classifyStatus(404), { bucket: 'dead', reason: 'http-404' });
  assert.deepEqual(classifyStatus(410), { bucket: 'dead', reason: 'http-410' });
});

test('classifyStatus maps every other status to unverifiable', () => {
  [100, 199, 400, 401, 403, 405, 418, 429, 451, 500, 502, 503, 599].forEach(status => {
    assert.deepEqual(classifyStatus(status), { bucket: 'unverifiable', reason: `http-${status}` });
  });
});

test('a 2xx response is ok', async () => {
  const { fetchImpl, calls } = createStatusFetch({ HEAD: 200 });

  const result = onlyResult(await scan([{ url: 'https://a.example/page' }], { fetchImpl }));

  assert.equal(result.bucket, 'ok');
  assert.equal(result.reason, 'http-200');
  assert.equal(result.status, 200);
  assert.equal(calls.length, 1);
});

test('a 3xx response is ok', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 301 });

  const result = onlyResult(await scan([{ url: 'https://a.example/page' }], { fetchImpl }));

  assert.equal(result.bucket, 'ok');
  assert.equal(result.reason, 'http-301');
});

test('a 404 response is dead', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 404 });

  const result = onlyResult(await scan([{ url: 'https://a.example/gone' }], { fetchImpl }));

  assert.equal(result.bucket, 'dead');
  assert.equal(result.reason, 'http-404');
  assert.equal(result.status, 404);
});

test('a 410 response is dead', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 410 });

  const result = onlyResult(await scan([{ url: 'https://a.example/gone' }], { fetchImpl }));

  assert.equal(result.bucket, 'dead');
  assert.equal(result.reason, 'http-410');
});

test('a 401 response is unverifiable, never dead', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 401 });

  const result = onlyResult(await scan([{ url: 'https://a.example/private' }], { fetchImpl }));

  assert.equal(result.bucket, 'unverifiable');
  assert.equal(result.reason, 'http-401');
});

test('a 403 response is unverifiable, never dead', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 403 });

  const result = onlyResult(await scan([{ url: 'https://a.example/forbidden' }], { fetchImpl }));

  assert.equal(result.bucket, 'unverifiable');
  assert.equal(result.reason, 'http-403');
});

test('a 429 response is unverifiable, never dead', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 429 });

  const result = onlyResult(await scan([{ url: 'https://a.example/throttled' }], { fetchImpl }));

  assert.equal(result.bucket, 'unverifiable');
  assert.equal(result.reason, 'http-429');
});

test('an unlisted 4xx response is unverifiable, never dead', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 418 });

  const result = onlyResult(await scan([{ url: 'https://a.example/teapot' }], { fetchImpl }));

  assert.equal(result.bucket, 'unverifiable');
  assert.equal(result.reason, 'http-418');
});

test('a 5xx response is unverifiable, never dead', async () => {
  for (const status of [500, 502, 503]) {
    const { fetchImpl } = createStatusFetch({ HEAD: status });

    const result = onlyResult(await scan([{ url: 'https://a.example/broken' }], { fetchImpl }));

    assert.equal(result.bucket, 'unverifiable');
    assert.equal(result.reason, `http-${status}`);
  }
});

test('the first request uses HEAD', async () => {
  const { fetchImpl, calls } = createStatusFetch({ HEAD: 200 });

  await scan([{ url: 'https://a.example/page' }], { fetchImpl });

  assert.equal(calls[0].method, 'HEAD');
  assert.equal(calls[0].url, 'https://a.example/page');
});

test('a 405 on HEAD is retried once with GET and classified by the GET status', async () => {
  const { fetchImpl, calls } = createStatusFetch({ HEAD: 405, GET: 200 });

  const result = onlyResult(await scan([{ url: 'https://a.example/page' }], { fetchImpl }));

  assert.deepEqual(calls.map(call => call.method), ['HEAD', 'GET']);
  assert.equal(calls[1].url, 'https://a.example/page');
  assert.equal(result.bucket, 'ok');
  assert.equal(result.reason, 'http-200');
  assert.equal(result.method, 'GET');
  assert.equal(result.attempts, 2);
});

test('a 501 on HEAD is retried once with GET and can become dead', async () => {
  const { fetchImpl, calls } = createStatusFetch({ HEAD: 501, GET: 404 });

  const result = onlyResult(await scan([{ url: 'https://a.example/page' }], { fetchImpl }));

  assert.deepEqual(calls.map(call => call.method), ['HEAD', 'GET']);
  assert.equal(result.bucket, 'dead');
  assert.equal(result.reason, 'http-404');
  assert.equal(result.attempts, 2);
});

test('a 400 on HEAD is retried once with GET and can stay unverifiable', async () => {
  const { fetchImpl, calls } = createStatusFetch({ HEAD: 400, GET: 403 });

  const result = onlyResult(await scan([{ url: 'https://a.example/page' }], { fetchImpl }));

  assert.deepEqual(calls.map(call => call.method), ['HEAD', 'GET']);
  assert.equal(result.bucket, 'unverifiable');
  assert.equal(result.reason, 'http-403');
  assert.equal(result.attempts, 2);
});

test('a retry that still fails is classified by the rules and reported with two attempts', async () => {
  const { fetchImpl, calls } = createStatusFetch({ HEAD: 405, GET: 405 });

  const result = onlyResult(await scan([{ url: 'https://a.example/page' }], { fetchImpl }));

  assert.equal(calls.length, 2);
  assert.equal(result.bucket, 'unverifiable');
  assert.equal(result.reason, 'http-405');
  assert.equal(result.attempts, 2);
  assert.equal(result.method, 'GET');
});

test('a GET retry that dead-ends is still never retried a third time', async () => {
  const { fetchImpl, calls } = createStatusFetch({ HEAD: 405, GET: 400 });

  const result = onlyResult(await scan([{ url: 'https://a.example/page' }], { fetchImpl }));

  assert.equal(calls.length, 2);
  assert.equal(result.attempts, 2);
});

test('no retry happens on statuses outside 400, 405 and 501', async () => {
  for (const status of [200, 301, 401, 403, 404, 410, 418, 429, 500, 503]) {
    const { fetchImpl, calls } = createStatusFetch({ HEAD: status, GET: 200 });

    const result = onlyResult(await scan([{ url: 'https://a.example/page' }], { fetchImpl }));

    assert.equal(calls.length, 1, `status ${status} must not be retried`);
    assert.equal(result.attempts, 1);
    assert.equal(result.method, 'HEAD');
  }
});

test('a network error is unverifiable with a network-error reason', async () => {
  const { fetchImpl, calls } = createStubFetch(() => Promise.reject(new TypeError('Failed to fetch')));

  const result = onlyResult(await scan([{ url: 'https://a.example/page' }], { fetchImpl }));

  assert.equal(result.bucket, 'unverifiable');
  assert.equal(result.reason, 'network-error');
  assert.equal(result.status, null);
  assert.equal(calls.length, 1, 'a network error is not retried');
});

test('a fetch implementation that throws synchronously is unverifiable and does not break the scan', async () => {
  const { fetchImpl } = createStubFetch(() => {
    throw new Error('boom');
  });

  const outcome = await scan(
    [{ url: 'https://a.example/one' }, { url: 'https://b.example/two' }],
    { fetchImpl }
  );

  assert.equal(outcome.results.length, 2);
  outcome.results.forEach(result => {
    assert.equal(result.bucket, 'unverifiable');
    assert.equal(result.reason, 'network-error');
  });
});

test('a response without a numeric status is unverifiable with an invalid-response reason', async () => {
  const { fetchImpl } = createStubFetch(() => ({}));

  const result = onlyResult(await scan([{ url: 'https://a.example/page' }], { fetchImpl }));

  assert.equal(result.bucket, 'unverifiable');
  assert.equal(result.reason, 'invalid-response');
});

test('a request that never settles is aborted and classified as unverifiable with a timeout reason', async () => {
  const timers = createFakeTimers();
  const { sleep } = createFakeSleep();
  const never = deferred();
  const { fetchImpl, calls } = createStubFetch(() => never.promise);

  const scanPromise = scanBookmarks([{ url: 'https://a.example/slow' }], { fetchImpl, timers, sleep });

  await waitFor(() => timers.pending.length === 1, 'a timeout was scheduled');
  timers.fireAll();

  const result = onlyResult(await scanPromise);

  assert.equal(result.bucket, 'unverifiable');
  assert.equal(result.reason, 'timeout');
  assert.equal(result.status, null);
  assert.equal(calls[0].signal.aborted, true, 'the request must be aborted');
});

test('the timeout uses the default and is overridable', async () => {
  const defaultTimers = createFakeTimers();
  const { fetchImpl } = createStubFetch(() => deferred().promise);

  const defaultScan = scanBookmarks([{ url: 'https://a.example/slow' }], {
    fetchImpl,
    timers: defaultTimers,
    sleep: createFakeSleep().sleep
  });

  await waitFor(() => defaultTimers.pending.length === 1, 'default timeout scheduled');
  defaultTimers.fireAll();
  await defaultScan;

  assert.deepEqual(defaultTimers.delays, [DEFAULT_TIMEOUT_MS]);

  const customTimers = createFakeTimers();
  const customScan = scanBookmarks([{ url: 'https://a.example/slow' }], {
    fetchImpl,
    timers: customTimers,
    sleep: createFakeSleep().sleep,
    timeoutMs: 1234
  });

  await waitFor(() => customTimers.pending.length === 1, 'custom timeout scheduled');
  customTimers.fireAll();
  await customScan;

  assert.deepEqual(customTimers.delays, [1234]);
});

test('a completed request clears its timeout', async () => {
  const timers = createFakeTimers();
  const { fetchImpl } = createStatusFetch({ HEAD: 200 });

  const outcome = await scanBookmarks([{ url: 'https://a.example/page' }], {
    fetchImpl,
    timers,
    sleep: createFakeSleep().sleep
  });

  assert.equal(outcome.results[0].bucket, 'ok');
  assert.equal(timers.pending.length, 0, 'no timeout may stay armed after a settled request');
});

test('every non-http scheme is unverifiable with an unsupported-scheme reason and costs no request', async () => {
  const urls = [
    'chrome://extensions',
    'about:blank',
    'javascript:void(0)',
    'file:///home/user/notes.txt',
    'data:text/plain,hello',
    'ftp://files.example/pub',
    'mailto:someone@example.com'
  ];

  const { fetchImpl, calls } = createStubFetch(() => response(200));

  const outcome = await scan(urls.map(url => ({ url })), { fetchImpl });

  assert.equal(calls.length, 0, 'unsupported schemes must never reach the network');
  outcome.results.forEach(result => {
    assert.equal(result.bucket, 'unverifiable');
    assert.equal(result.reason, 'unsupported-scheme');
  });
});

test('a malformed url is unverifiable with an invalid-url reason and costs no request', async () => {
  const { fetchImpl, calls } = createStubFetch(() => response(200));

  const outcome = await scan(
    [{ url: 'not a url' }, { url: 'http://' }, { url: '://missing-scheme' }],
    { fetchImpl }
  );

  assert.equal(calls.length, 0);
  outcome.results.forEach(result => {
    assert.equal(result.bucket, 'unverifiable');
    assert.equal(result.reason, 'invalid-url');
  });
});

test('a missing or non-string url is unverifiable with a missing-url reason and costs no request', async () => {
  const { fetchImpl, calls } = createStubFetch(() => response(200));

  const outcome = await scan(
    [{ title: 'no url' }, { url: null }, { url: 42 }, { url: '' }, { url: '   ' }],
    { fetchImpl }
  );

  assert.equal(calls.length, 0);
  outcome.results.forEach(result => {
    assert.equal(result.bucket, 'unverifiable');
    assert.equal(result.reason, 'missing-url');
  });
});

test('a non-object entry is unverifiable and does not throw', async () => {
  const { fetchImpl, calls } = createStubFetch(() => response(200));

  const outcome = await scan([null, undefined, 'https://a.example/page', 7], { fetchImpl });

  assert.equal(outcome.results.length, 4);
  assert.equal(calls.length, 0, 'only bookmark objects carry a url');
  outcome.results.forEach(result => {
    assert.equal(result.bucket, 'unverifiable');
    assert.equal(result.reason, 'missing-url');
  });
});

test('an empty list returns no results and issues no request', async () => {
  const { fetchImpl, calls } = createStubFetch(() => response(200));

  const outcome = await scan([], { fetchImpl });

  assert.deepEqual(outcome.results, []);
  assert.equal(calls.length, 0);
  assert.deepEqual(outcome.counts, { total: 0, ok: 0, dead: 0, unverifiable: 0 });
});

test('a non-array input returns no results and does not throw', async () => {
  const { fetchImpl } = createStubFetch(() => response(200));

  for (const input of [null, undefined, 'nope', 42, {}]) {
    const outcome = await scan(input, { fetchImpl });
    assert.deepEqual(outcome.results, []);
  }
});

test('a missing or non-function fetch implementation never throws', async () => {
  for (const fetchImpl of [undefined, null, 'fetch', 42, {}]) {
    const outcome = await scan([{ url: 'https://a.example/page' }], { fetchImpl });
    const result = onlyResult(outcome);

    assert.equal(result.bucket, 'unverifiable');
    assert.equal(result.reason, 'fetch-unavailable');
  }
});

test('the global concurrency limit caps the number of in-flight requests', async () => {
  const inFlight = { current: 0, max: 0 };
  const { fetchImpl } = createStubFetch(() => {
    inFlight.current += 1;
    inFlight.max = Math.max(inFlight.max, inFlight.current);
    return Promise.resolve().then(() => {
      inFlight.current -= 1;
      return response(200);
    });
  });

  const bookmarks = Array.from({ length: 12 }, (_, index) => ({
    url: `https://host${index}.example/page`
  }));

  const outcome = await scan(bookmarks, { fetchImpl, concurrency: 3 });

  assert.equal(outcome.results.length, 12);
  assert.equal(inFlight.max, 3, 'never more than the configured number of requests in flight');
});

test('the default concurrency limit is applied when none is given', async () => {
  const inFlight = { current: 0, max: 0 };
  const { fetchImpl } = createStubFetch(() => {
    inFlight.current += 1;
    inFlight.max = Math.max(inFlight.max, inFlight.current);
    return Promise.resolve().then(() => {
      inFlight.current -= 1;
      return response(200);
    });
  });

  const bookmarks = Array.from({ length: DEFAULT_CONCURRENCY * 3 }, (_, index) => ({
    url: `https://host${index}.example/page`
  }));

  await scan(bookmarks, { fetchImpl });

  assert.equal(inFlight.max, DEFAULT_CONCURRENCY);
});

test('a concurrency limit of one serializes the whole scan', async () => {
  const inFlight = { current: 0, max: 0 };
  const { fetchImpl } = createStubFetch(() => {
    inFlight.current += 1;
    inFlight.max = Math.max(inFlight.max, inFlight.current);
    return Promise.resolve().then(() => {
      inFlight.current -= 1;
      return response(200);
    });
  });

  const bookmarks = Array.from({ length: 5 }, (_, index) => ({
    url: `https://host${index}.example/page`
  }));

  await scan(bookmarks, { fetchImpl, concurrency: 1 });

  assert.equal(inFlight.max, 1);
});

test('a non-positive or non-numeric concurrency limit falls back to a working pool', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 200 });
  const bookmarks = [{ url: 'https://a.example/one' }, { url: 'https://b.example/two' }];

  for (const concurrency of [0, -1, NaN, 'three', null, undefined]) {
    const outcome = await scan(bookmarks, { fetchImpl, concurrency });
    assert.equal(outcome.results.length, 2);
    outcome.results.forEach(result => assert.equal(result.bucket, 'ok'));
  }
});

test('two urls on the same host never overlap', async () => {
  const events = [];
  const perHostInFlight = { current: 0, max: 0 };
  const { fetchImpl, calls } = createStubFetch(call => {
    const host = new URL(call.url).host;
    events.push(`start:${host}`);
    perHostInFlight.current += 1;
    perHostInFlight.max = Math.max(perHostInFlight.max, perHostInFlight.current);

    return Promise.resolve().then(() => {
      perHostInFlight.current -= 1;
      events.push(`end:${host}`);
      return response(200);
    });
  });

  const bookmarks = [
    { url: 'https://same.example/one' },
    { url: 'https://same.example/two' },
    { url: 'https://same.example/three' }
  ];

  const outcome = await scan(bookmarks, { fetchImpl, concurrency: 3 });

  assert.equal(calls.length, 3);
  assert.equal(outcome.results.length, 3);
  assert.equal(perHostInFlight.max, 1, 'a host must never see two concurrent requests');
  assert.deepEqual(events, [
    'start:same.example',
    'end:same.example',
    'start:same.example',
    'end:same.example',
    'start:same.example',
    'end:same.example'
  ]);
});

test('the politeness delay is applied between consecutive requests to the same host', async () => {
  const events = [];
  const { fetchImpl } = createStubFetch(call => {
    events.push(`request:${call.url}`);
    return Promise.resolve().then(() => response(200));
  });
  const { sleep, delays } = createFakeSleep();
  const trackedSleep = async ms => {
    events.push(`sleep:${ms}`);
    await sleep(ms);
  };

  const bookmarks = [
    { url: 'https://same.example/one' },
    { url: 'https://same.example/two' },
    { url: 'https://same.example/three' }
  ];

  await scanBookmarks(bookmarks, {
    fetchImpl,
    sleep: trackedSleep,
    timers: createFakeTimers(),
    concurrency: 3
  });

  assert.deepEqual(delays, [DEFAULT_HOST_DELAY_MS, DEFAULT_HOST_DELAY_MS]);
  assert.deepEqual(events, [
    'request:https://same.example/one',
    `sleep:${DEFAULT_HOST_DELAY_MS}`,
    'request:https://same.example/two',
    `sleep:${DEFAULT_HOST_DELAY_MS}`,
    'request:https://same.example/three'
  ]);
});

test('the first request to a host is not delayed', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 200 });
  const { sleep, delays } = createFakeSleep();

  await scanBookmarks([{ url: 'https://same.example/only' }], {
    fetchImpl,
    sleep,
    timers: createFakeTimers()
  });

  assert.deepEqual(delays, []);
});

test('distinct hosts do not wait on each other', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 200 });
  const { sleep, delays } = createFakeSleep();

  const bookmarks = Array.from({ length: 4 }, (_, index) => ({
    url: `https://host${index}.example/page`
  }));

  const outcome = await scanBookmarks(bookmarks, {
    fetchImpl,
    sleep,
    timers: createFakeTimers()
  });

  assert.equal(outcome.results.length, 4);
  assert.deepEqual(delays, [], 'no politeness delay between different hosts');
});

test('the per-host delay is overridable', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 200 });
  const { sleep, delays } = createFakeSleep();

  await scanBookmarks(
    [{ url: 'https://same.example/one' }, { url: 'https://same.example/two' }],
    { fetchImpl, sleep, timers: createFakeTimers(), hostDelayMs: 42 }
  );

  assert.deepEqual(delays, [42]);
});

test('a zero per-host delay still serializes the host without sleeping', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 200 });
  const { sleep, delays } = createFakeSleep();

  await scanBookmarks(
    [{ url: 'https://same.example/one' }, { url: 'https://same.example/two' }],
    { fetchImpl, sleep, timers: createFakeTimers(), hostDelayMs: 0 }
  );

  assert.deepEqual(delays, []);
});

test('the scan arms no real timer', async () => {
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  let realTimerCalls = 0;

  globalThis.setTimeout = (...args) => {
    realTimerCalls += 1;
    return originalSetTimeout(...args);
  };
  globalThis.clearTimeout = (...args) => originalClearTimeout(...args);

  const { fetchImpl } = createStatusFetch({ HEAD: 200 });

  try {
    await scan(
      [{ url: 'https://a.example/one' }, { url: 'https://a.example/two' }],
      { fetchImpl }
    );
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }

  assert.equal(realTimerCalls, 0, 'the engine must go through the injected clock only');
});

test('the engine does not mutate the input array or the bookmark objects', async () => {
  const bookmarks = [
    { id: '1', title: 'One', url: 'https://a.example/one', folderPath: 'Bar', folderName: 'Bar' },
    { id: '2', title: 'Two', url: 'https://b.example/two', folderPath: 'Bar', folderName: 'Bar' },
    { id: '3', title: 'Three', url: 'chrome://extensions', folderPath: 'Bar', folderName: 'Bar' }
  ];
  const snapshot = structuredClone(bookmarks);

  const { fetchImpl } = createStatusFetch({ HEAD: 200 });
  const outcome = await scan(bookmarks, { fetchImpl });

  assert.deepEqual(bookmarks, snapshot);
  assert.equal(bookmarks.length, 3);
  outcome.results.forEach((result, index) => {
    assert.notEqual(result, bookmarks[index], 'a result must not be the input object');
    assert.equal(result.id, bookmarks[index].id);
    assert.equal(result.title, bookmarks[index].title);
    assert.equal(result.url, bookmarks[index].url);
  });
});

test('progress is reported once for every item, including unsupported schemes', async () => {
  const bookmarks = [
    { url: 'https://a.example/one' },
    { url: 'chrome://extensions' },
    { url: 'https://b.example/two' },
    { url: 'not a url' }
  ];
  const { fetchImpl } = createStatusFetch({ HEAD: 200 });
  const events = [];

  const outcome = await scan(bookmarks, {
    fetchImpl,
    onProgress: event => events.push(event)
  });

  assert.equal(events.length, bookmarks.length);
  assert.deepEqual(events.map(event => event.completed), [1, 2, 3, 4]);
  events.forEach(event => assert.equal(event.total, bookmarks.length));

  // Progress follows completion order, so the events are matched back to the input by index.
  events.forEach(event => {
    assert.ok(outcome.results.includes(event.result), 'a progress event must carry the final result');
  });
  assert.deepEqual(
    events.map(event => event.result).sort((left, right) => left.index - right.index),
    outcome.results
  );
  assert.ok(
    events.some(event => event.result.reason === 'unsupported-scheme'),
    'an unsupported scheme is reported too, even though it costs no request'
  );
});

test('progress reports the counts of the buckets already seen', async () => {
  const bookmarks = [
    { url: 'https://a.example/ok' },
    { url: 'https://b.example/gone' },
    { url: 'chrome://extensions' }
  ];
  const { fetchImpl } = createStubFetch(call => response(call.url.includes('gone') ? 404 : 200));
  const events = [];

  const outcome = await scan(bookmarks, {
    fetchImpl,
    onProgress: event => events.push(event)
  });

  assert.deepEqual(outcome.counts, { total: 3, ok: 1, dead: 1, unverifiable: 1 });
  const last = events[events.length - 1];
  assert.equal(last.completed, 3);
  assert.equal(last.total, 3);
});

test('an onProgress callback that throws does not break the scan', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 200 });

  const outcome = await scan(
    [{ url: 'https://a.example/one' }, { url: 'https://b.example/two' }],
    {
      fetchImpl,
      onProgress: () => {
        throw new Error('observer exploded');
      }
    }
  );

  assert.equal(outcome.results.length, 2);
  outcome.results.forEach(result => assert.equal(result.bucket, 'ok'));
});

test('a non-function onProgress is ignored', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 200 });

  const outcome = await scan([{ url: 'https://a.example/one' }], { fetchImpl, onProgress: 'nope' });

  assert.equal(outcome.results.length, 1);
});

test('results keep the input order even when hosts finish out of order', async () => {
  const { fetchImpl } = createStubFetch(call => {
    const ticks = call.url.includes('slow') ? 6 : 1;
    let chain = Promise.resolve();
    for (let index = 0; index < ticks; index++) {
      chain = chain.then(() => undefined);
    }
    return chain.then(() => response(200));
  });

  const bookmarks = [
    { url: 'https://slow.example/one' },
    { url: 'https://fast.example/two' },
    { url: 'https://slower.example/three' }
  ];

  const outcome = await scan(bookmarks, { fetchImpl });

  assert.deepEqual(outcome.results.map(result => result.url), [
    'https://slow.example/one',
    'https://fast.example/two',
    'https://slower.example/three'
  ]);
});

test('the outcome never proposes a deletion: it only classifies', async () => {
  const { fetchImpl } = createStatusFetch({ HEAD: 404 });

  const outcome = await scan([{ id: '1', url: 'https://a.example/gone' }], { fetchImpl });
  const result = onlyResult(outcome);

  assert.deepEqual(Object.keys(result).sort(), [
    'attempts',
    'bucket',
    'id',
    'index',
    'method',
    'reason',
    'status',
    'title',
    'url'
  ]);
  assert.equal(result.bucket, 'dead');
});
