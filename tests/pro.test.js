import test from 'node:test';
import assert from 'node:assert/strict';

import { isPro } from '../src/shared/pro.js';

/**
 * Builds a reader stub that resolves with the given raw flag value.
 * @param {*} value
 * @returns {() => Promise<*>}
 */
function readerReturning(value) {
  return async () => value;
}

/**
 * Builds a reader stub that rejects, the way a storage read fails at runtime.
 * @param {Error} [error]
 * @returns {() => Promise<never>}
 */
function readerRejecting(error = new Error('storage unavailable')) {
  return async () => {
    throw error;
  };
}

/**
 * Installs a minimal `chrome` global exposing `storage.local.get` and restores the previous state.
 * @param {(keys: Array<string>, callback: Function) => void} get
 * @returns {() => void} restore function
 */
function installChromeStorage(get) {
  const hadChrome = 'chrome' in globalThis;
  const previous = globalThis.chrome;

  globalThis.chrome = { storage: { local: { get } } };

  return () => {
    if (hadChrome) {
      globalThis.chrome = previous;
    } else {
      delete globalThis.chrome;
    }
  };
}

test('isPro returns a promise', () => {
  const result = isPro(readerReturning(undefined));

  assert.ok(result instanceof Promise);
  return result;
});

test('flag absent resolves to false', async () => {
  assert.equal(await isPro(readerReturning(undefined)), false);
});

test('flag true resolves to true', async () => {
  assert.equal(await isPro(readerReturning(true)), true);
});

test('flag false resolves to false', async () => {
  assert.equal(await isPro(readerReturning(false)), false);
});

test('flag set to a string resolves to false', async () => {
  assert.equal(await isPro(readerReturning('true')), false);
});

test('flag set to a number resolves to false', async () => {
  assert.equal(await isPro(readerReturning(1)), false);
  assert.equal(await isPro(readerReturning(0)), false);
});

test('flag set to null resolves to false', async () => {
  assert.equal(await isPro(readerReturning(null)), false);
});

test('flag set to an object resolves to false', async () => {
  assert.equal(await isPro(readerReturning({ pro: true })), false);
  assert.equal(await isPro(readerReturning([])), false);
});

test('a storage read that rejects resolves to false without throwing', async () => {
  await assert.doesNotReject(async () => {
    assert.equal(await isPro(readerRejecting()), false);
  });
});

test('a reader that throws synchronously resolves to false without throwing', async () => {
  const throwingReader = () => {
    throw new Error('boom');
  };

  await assert.doesNotReject(async () => {
    assert.equal(await isPro(throwingReader), false);
  });
});

test('a reader that is not a function resolves to false without throwing', async () => {
  await assert.doesNotReject(async () => {
    assert.equal(await isPro(null), false);
    assert.equal(await isPro('chrome.storage.local'), false);
    assert.equal(await isPro({}), false);
  });
});

test('no argument and no chrome global resolves to false without throwing', async () => {
  assert.equal('chrome' in globalThis, false, 'this test requires a chrome-free global');

  await assert.doesNotReject(async () => {
    assert.equal(await isPro(), false);
  });
});

test('the default reader reads the flag from chrome.storage.local', async () => {
  const requestedKeys = [];

  const restore = installChromeStorage((keys, callback) => {
    requestedKeys.push(keys);
    callback({ pro: true });
  });

  try {
    assert.equal(await isPro(), true);
  } finally {
    restore();
  }

  assert.deepEqual(requestedKeys, [['pro']]);
});

test('the default reader resolves to false when the key is absent from storage', async () => {
  const restore = installChromeStorage((keys, callback) => callback({}));

  try {
    assert.equal(await isPro(), false);
  } finally {
    restore();
  }
});

test('the default reader resolves to false when chrome exists without storage', async () => {
  const restore = installChromeStorage(null);
  globalThis.chrome = { runtime: {} };

  try {
    await assert.doesNotReject(async () => {
      assert.equal(await isPro(), false);
    });
  } finally {
    restore();
  }
});
