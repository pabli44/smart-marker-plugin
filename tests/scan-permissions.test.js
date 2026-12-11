import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  SCAN_HOST_ORIGINS,
  withScanHostPermissions
} from '../src/shared/scan-permissions.js';

/**
 * Builds a permissions API stub that records every call, in order, with its payload.
 *
 * Each handler receives the permissions payload and returns whatever the test wants the Chrome API
 * to return; a handler that is not supplied resolves with `true`, the "happy path" answer.
 *
 * @param {{request?: Function, remove?: Function, contains?: Function}} [handlers]
 * @returns {{calls: Array<{method: string, permissions?: Object}>, request: Function, remove: Function, contains: Function}}
 */
function createApi(handlers = {}) {
  const calls = [];

  const record = (method, handler) => permissions => {
    calls.push({ method, permissions });

    return handler ? handler(permissions) : Promise.resolve(true);
  };

  return {
    calls,
    request: record('request', handlers.request),
    remove: record('remove', handlers.remove),
    contains: record('contains', handlers.contains)
  };
}

/**
 * Builds a scan callback that records itself in the same call log as the API stub.
 * @param {Array<{method: string}>} calls
 * @param {*} [value] value the scan resolves with
 * @returns {() => Promise<*>}
 */
function scanRecording(calls, value = 'scan-result') {
  return async () => {
    calls.push({ method: 'scan' });

    return value;
  };
}

/**
 * Installs a minimal `chrome` global exposing `permissions` and restores the previous state.
 * @param {Object} permissions
 * @returns {() => void} restore function
 */
function installChromePermissions(permissions) {
  const hadChrome = 'chrome' in globalThis;
  const previous = globalThis.chrome;

  globalThis.chrome = { permissions };

  return () => {
    if (hadChrome) {
      globalThis.chrome = previous;
    } else {
      delete globalThis.chrome;
    }
  };
}

test('withScanHostPermissions returns a promise', () => {
  const api = createApi();
  const result = withScanHostPermissions(scanRecording(api.calls), api);

  assert.ok(result instanceof Promise);

  return result;
});

test('the permissions request is issued synchronously, before the helper returns', async () => {
  const api = createApi();
  const pending = withScanHostPermissions(scanRecording(api.calls), api);

  // Still inside the caller's stack: no await has run yet, so the request must already be recorded.
  assert.deepEqual(
    api.calls.map(call => call.method),
    ['request'],
    'request() must be called synchronously, before any await or promise work'
  );

  await pending;
});

test('the permissions request happens before the scan callback starts', async () => {
  const api = createApi();
  let scanStartedBeforeRequest = null;

  const outcome = await withScanHostPermissions(async () => {
    scanStartedBeforeRequest = api.calls.some(call => call.method === 'request');
    api.calls.push({ method: 'scan' });

    return 'scan-result';
  }, api);

  assert.equal(scanStartedBeforeRequest, true);
  assert.deepEqual(api.calls.map(call => call.method), ['request', 'scan', 'remove']);
  assert.equal(outcome.reason, 'scan-completed');
});

test('the helper never calls contains before request', async () => {
  const api = createApi();

  await withScanHostPermissions(scanRecording(api.calls), api);

  assert.equal(
    api.calls.some(call => call.method === 'contains'),
    false,
    'a contains() pre-check would await before request() and drop the user gesture'
  );
});

test('the requested origins are exactly the scan host origins', async () => {
  const api = createApi();

  await withScanHostPermissions(scanRecording(api.calls), api);

  const request = api.calls.find(call => call.method === 'request');

  assert.deepEqual(request.permissions, { origins: ['http://*/*', 'https://*/*'] });
  assert.deepEqual(SCAN_HOST_ORIGINS, ['http://*/*', 'https://*/*']);
});

test('a granted request runs the scan callback once and returns its result', async () => {
  const api = createApi();
  let scanRuns = 0;

  const outcome = await withScanHostPermissions(async () => {
    scanRuns += 1;

    return { counts: { dead: 1 } };
  }, api);

  assert.equal(scanRuns, 1);
  assert.equal(outcome.granted, true);
  assert.equal(outcome.reason, 'scan-completed');
  assert.deepEqual(outcome.result, { counts: { dead: 1 } });
  assert.equal(outcome.error, undefined);
});

test('the host permissions are revoked after a successful scan', async () => {
  const api = createApi();

  const outcome = await withScanHostPermissions(scanRecording(api.calls), api);

  const remove = api.calls.find(call => call.method === 'remove');

  assert.ok(remove, 'remove() must be called after the scan');
  assert.deepEqual(remove.permissions, { origins: ['http://*/*', 'https://*/*'] });
  assert.equal(outcome.revoked, true);
  assert.deepEqual(api.calls.map(call => call.method), ['request', 'scan', 'remove']);
});

test('a scan that throws still revokes and never lets the error escape', async () => {
  const api = createApi();
  const failure = new Error('scan exploded');

  const outcome = await withScanHostPermissions(async () => {
    api.calls.push({ method: 'scan' });

    throw failure;
  }, api);

  assert.equal(outcome.granted, true);
  assert.equal(outcome.reason, 'scan-failed');
  assert.equal(outcome.error, failure);
  assert.equal(outcome.result, undefined);
  assert.equal(outcome.revoked, true);
  assert.deepEqual(api.calls.map(call => call.method), ['request', 'scan', 'remove']);
});

test('a scan that throws synchronously still revokes and never lets the error escape', async () => {
  const api = createApi();

  const outcome = await withScanHostPermissions(() => {
    api.calls.push({ method: 'scan' });

    throw new Error('sync boom');
  }, api);

  assert.equal(outcome.reason, 'scan-failed');
  assert.equal(outcome.revoked, true);
  assert.equal(api.calls.some(call => call.method === 'remove'), true);
});

test('a denied request does not run the scan callback', async () => {
  const api = createApi({ request: () => Promise.resolve(false) });
  let scanRuns = 0;

  const outcome = await withScanHostPermissions(async () => {
    scanRuns += 1;

    return 'never';
  }, api);

  assert.equal(scanRuns, 0);
  assert.equal(outcome.granted, false);
  assert.equal(outcome.reason, 'denied');
  assert.equal(outcome.result, undefined);
});

test('a request that resolves with a non-boolean does not run the scan callback', async () => {
  const api = createApi({ request: () => Promise.resolve('yes') });
  let scanRuns = 0;

  const outcome = await withScanHostPermissions(async () => {
    scanRuns += 1;

    return 'never';
  }, api);

  assert.equal(scanRuns, 0);
  assert.equal(outcome.granted, false);
  assert.equal(outcome.reason, 'denied');
});

test('a request that rejects does not run the scan callback and does not throw', async () => {
  const api = createApi({ request: () => Promise.reject(new Error('no user gesture')) });
  let scanRuns = 0;

  let outcome;

  await assert.doesNotReject(async () => {
    outcome = await withScanHostPermissions(async () => {
      scanRuns += 1;

      return 'never';
    }, api);
  });

  assert.equal(scanRuns, 0);
  assert.equal(outcome.granted, false);
  assert.equal(outcome.reason, 'request-failed');
  assert.equal(outcome.error.message, 'no user gesture');
});

test('a request that throws synchronously does not run the scan and does not throw', async () => {
  const api = createApi({
    request: () => {
      throw new Error('gesture required');
    }
  });
  let scanRuns = 0;

  let outcome;

  await assert.doesNotReject(async () => {
    outcome = await withScanHostPermissions(async () => {
      scanRuns += 1;

      return 'never';
    }, api);
  });

  assert.equal(scanRuns, 0);
  assert.equal(outcome.granted, false);
  assert.equal(outcome.reason, 'request-failed');
});

test('a request that returns a non-promise does not run the scan and does not throw', async () => {
  const api = createApi({ request: () => undefined });
  let scanRuns = 0;

  const outcome = await withScanHostPermissions(async () => {
    scanRuns += 1;

    return 'never';
  }, api);

  assert.equal(scanRuns, 0);
  assert.equal(outcome.granted, false);
  assert.equal(outcome.reason, 'request-failed');
});

test('a missing permissions API does not run the scan and does not throw', async () => {
  let scanRuns = 0;

  const scan = async () => {
    scanRuns += 1;

    return 'never';
  };

  for (const api of [null, undefined, {}, { remove: () => Promise.resolve(true) }, 'permissions']) {
    const outcome = await withScanHostPermissions(scan, api);

    assert.equal(outcome.granted, false);
    assert.equal(outcome.reason, 'api-unavailable');
  }

  assert.equal(scanRuns, 0);
});

test('no injected API and no chrome global degrades to no host access', async () => {
  assert.equal('chrome' in globalThis, false, 'this test requires a chrome-free global');

  let scanRuns = 0;

  const outcome = await withScanHostPermissions(async () => {
    scanRuns += 1;

    return 'never';
  });

  assert.equal(scanRuns, 0);
  assert.equal(outcome.granted, false);
  assert.equal(outcome.reason, 'api-unavailable');
});

test('a callback that is not a function never requests permissions and does not throw', async () => {
  const api = createApi();

  for (const callback of [undefined, null, 'scan', {}, 42]) {
    const outcome = await withScanHostPermissions(callback, api);

    assert.equal(outcome.granted, false);
    assert.equal(outcome.reason, 'invalid-callback');
  }

  assert.deepEqual(api.calls, []);
});

test('a remove that rejects does not let the error escape and reports revoked false', async () => {
  const api = createApi({ remove: () => Promise.reject(new Error('cannot revoke')) });

  let outcome;

  await assert.doesNotReject(async () => {
    outcome = await withScanHostPermissions(scanRecording(api.calls), api);
  });

  assert.equal(outcome.granted, true);
  assert.equal(outcome.reason, 'scan-completed');
  assert.equal(outcome.result, 'scan-result');
  assert.equal(outcome.revoked, false);
});

test('a remove that throws synchronously does not let the error escape', async () => {
  const api = createApi({
    remove: () => {
      throw new Error('remove exploded');
    }
  });

  const outcome = await withScanHostPermissions(scanRecording(api.calls), api);

  assert.equal(outcome.reason, 'scan-completed');
  assert.equal(outcome.revoked, false);
});

test('a remove that resolves false reports revoked false', async () => {
  const api = createApi({ remove: () => Promise.resolve(false) });

  const outcome = await withScanHostPermissions(scanRecording(api.calls), api);

  assert.equal(outcome.reason, 'scan-completed');
  assert.equal(outcome.revoked, false);
});

test('an API without a remove function still runs the scan and reports revoked false', async () => {
  const api = createApi();
  delete api.remove;

  const outcome = await withScanHostPermissions(scanRecording(api.calls), api);

  assert.equal(outcome.reason, 'scan-completed');
  assert.equal(outcome.result, 'scan-result');
  assert.equal(outcome.revoked, false);
});

test('the default API reads chrome.permissions from the global', async () => {
  const api = createApi();
  const restore = installChromePermissions(api);

  try {
    const outcome = await withScanHostPermissions(scanRecording(api.calls));

    assert.equal(outcome.reason, 'scan-completed');
    assert.deepEqual(api.calls.map(call => call.method), ['request', 'scan', 'remove']);
  } finally {
    restore();
  }
});

test('the default API degrades when chrome exists without permissions', async () => {
  const restore = installChromePermissions(undefined);

  try {
    let scanRuns = 0;

    const outcome = await withScanHostPermissions(async () => {
      scanRuns += 1;

      return 'never';
    });

    assert.equal(scanRuns, 0);
    assert.equal(outcome.granted, false);
    assert.equal(outcome.reason, 'api-unavailable');
  } finally {
    restore();
  }
});

test('the manifest declares the scan host origins as optional host permissions', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));

  assert.deepEqual(manifest.optional_host_permissions, ['http://*/*', 'https://*/*']);
  assert.deepEqual(manifest.optional_host_permissions, [...SCAN_HOST_ORIGINS]);
});

test('the required permissions array gains no host access and no new entry', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));

  assert.deepEqual(manifest.permissions, ['bookmarks', 'storage', 'sidePanel']);

  for (const permission of manifest.permissions) {
    assert.equal(permission.includes('://'), false, `${permission} looks like a host pattern`);
    assert.equal(permission.includes('*'), false, `${permission} looks like a host pattern`);
    assert.notEqual(permission, '<all_urls>');
  }

  assert.equal('host_permissions' in manifest, false);
  assert.equal('optional_permissions' in manifest, false);
});
