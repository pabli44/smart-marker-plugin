import test from 'node:test';
import assert from 'node:assert/strict';

import { isPro } from '../src/shared/pro.js';

import { defaultClaims, generateKeyPair, issueToken } from './support/license-fixtures.js';

const PRODUCT_ID = 'smart-marker-pro';
const NOW = 1800000000;

const issuer = await generateKeyPair();
const foreign = await generateKeyPair();

/**
 * Builds an in-memory storage stub shaped like the two keys the gate reads and writes.
 *
 * @param {{token?: *, highestIat?: *}} [initial]
 * @returns {{readState: Function, writeHighestIat: Function, writes: Array<number>, state: Object}}
 */
function createStorage(initial = {}) {
  const state = { token: initial.token, highestIat: initial.highestIat };
  const writes = [];

  return {
    state,
    writes,
    readState: async () => ({ ...state }),
    writeHighestIat: async (iat) => {
      writes.push(iat);
      state.highestIat = iat;
    }
  };
}

/**
 * Calls the gate with the issuer public key and an injected storage stub.
 *
 * @param {{token?: *, highestIat?: *}} stored
 * @param {Object} [overrides]
 * @returns {Promise<boolean>}
 */
function gate(stored = {}, overrides = {}) {
  const storage = createStorage(stored);

  return isPro({
    readState: storage.readState,
    writeHighestIat: storage.writeHighestIat,
    publicKey: issuer.publicKeyBase64Url,
    productId: PRODUCT_ID,
    blocklist: [],
    now: NOW,
    ...overrides
  });
}

/**
 * Installs a minimal `chrome` global exposing `storage.local` and restores the previous state.
 *
 * @param {{get?: Function, set?: Function}} [handlers]
 * @returns {() => void} restore function
 */
function installChromeStorage(handlers = {}) {
  const hadChrome = 'chrome' in globalThis;
  const previous = globalThis.chrome;
  const { get = undefined, set = undefined } = handlers || {};

  globalThis.chrome = {
    runtime: {},
    storage: {
      local: { get, set }
    }
  };

  return () => {
    if (hadChrome) {
      globalThis.chrome = previous;
    } else {
      delete globalThis.chrome;
    }
  };
}

test('isPro returns a promise', () => {
  const result = gate();

  assert.ok(result instanceof Promise);
  return result;
});

test('a valid stored token resolves to true', async () => {
  const token = await issueToken(issuer.privateKey);

  assert.equal(await gate({ token }), true);
});

test('an absent stored token resolves to false', async () => {
  assert.equal(await gate(), false);
  assert.equal(await gate({ token: null }), false);
});

test('a stored value that is not a string token resolves to false', async () => {
  for (const token of [true, false, 1, 0, {}, [], 'true']) {
    assert.equal(await gate({ token }), false);
  }
});

test('a tampered token resolves to false', async () => {
  const token = await issueToken(issuer.privateKey);
  const [prefix, , signature] = token.split('.');
  const tampered = await issueToken(issuer.privateKey, defaultClaims({ oid: 'order-9' }));
  const payload = tampered.split('.')[1];

  assert.equal(await gate({ token: `${prefix}.${payload}.${signature}` }), false);
});

test('a token signed by a foreign key resolves to false', async () => {
  assert.equal(await gate({ token: await issueToken(foreign.privateKey) }), false);
});

test('a token for another product resolves to false', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ pid: 'other-product' }));

  assert.equal(await gate({ token }), false);
});

test('a token for another version resolves to false', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ v: 2 }));

  assert.equal(await gate({ token }), false);
});

test('an expired token resolves to false', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ exp: NOW - 1 }));

  assert.equal(await gate({ token }), false);
});

test('a revoked order id resolves to false', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ oid: 'order-42' }));

  assert.equal(await gate({ token }, { blocklist: ['order-42'] }), false);
});

test('a clock rolled back below the stored highest iat resolves to false', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ iat: NOW }));

  assert.equal(await gate({ token, highestIat: NOW }, { now: NOW - 5000 }), false);
});

test('a malformed token resolves to false', async () => {
  for (const token of ['SMK.abc', 'OTHER.abc.def', 'SMK.a b.c', '']) {
    assert.equal(await gate({ token }), false);
  }
});

test('the stored highest iat is raised only after an accepted verification', async () => {
  const storage = createStorage({ token: await issueToken(issuer.privateKey, defaultClaims({ iat: 42 })) });

  assert.equal(
    await isPro({
      readState: storage.readState,
      writeHighestIat: storage.writeHighestIat,
      publicKey: issuer.publicKeyBase64Url,
      productId: PRODUCT_ID,
      blocklist: [],
      now: NOW
    }),
    true
  );

  assert.deepEqual(storage.writes, [42]);
  assert.equal(storage.state.highestIat, 42);
});

test('no highest iat is written for any rejected token', async () => {
  const rejected = [
    await issueToken(foreign.privateKey),
    await issueToken(issuer.privateKey, defaultClaims({ pid: 'other-product' })),
    await issueToken(issuer.privateKey, defaultClaims({ exp: NOW - 1 })),
    await issueToken(issuer.privateKey, defaultClaims({ oid: 'order-42' })),
    'SMK.not-a-token'
  ];

  for (const token of rejected) {
    const storage = createStorage({ token });

    assert.equal(
      await isPro({
        readState: storage.readState,
        writeHighestIat: storage.writeHighestIat,
        publicKey: issuer.publicKeyBase64Url,
        productId: PRODUCT_ID,
        blocklist: ['order-42'],
        now: NOW
      }),
      false
    );

    assert.deepEqual(storage.writes, []);
  }
});

test('an already stored highest iat is not rewritten with a lower value', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ iat: 100 }));
  const storage = createStorage({ token, highestIat: 500 });

  assert.equal(
    await isPro({
      readState: storage.readState,
      writeHighestIat: storage.writeHighestIat,
      publicKey: issuer.publicKeyBase64Url,
      productId: PRODUCT_ID,
      blocklist: [],
      now: NOW
    }),
    true
  );

  assert.deepEqual(storage.writes, []);
  assert.equal(storage.state.highestIat, 500);
});

test('a storage write that fails does not revoke an accepted verification', async () => {
  const token = await issueToken(issuer.privateKey);
  const storage = createStorage({ token });

  const result = await isPro({
    readState: storage.readState,
    writeHighestIat: async () => {
      throw new Error('storage write failed');
    },
    publicKey: issuer.publicKeyBase64Url,
    productId: PRODUCT_ID,
    blocklist: [],
    now: NOW
  });

  assert.equal(result, true);
});

test('a storage read that rejects resolves to false without throwing', async () => {
  await assert.doesNotReject(async () => {
    assert.equal(
      await isPro({
        readState: async () => {
          throw new Error('storage unavailable');
        },
        writeHighestIat: async () => {},
        publicKey: issuer.publicKeyBase64Url,
        productId: PRODUCT_ID,
        blocklist: [],
        now: NOW
      }),
      false
    );
  });
});

test('a reader that throws synchronously resolves to false without throwing', async () => {
  await assert.doesNotReject(async () => {
    assert.equal(
      await isPro({
        readState: () => {
          throw new Error('boom');
        },
        publicKey: issuer.publicKeyBase64Url,
        productId: PRODUCT_ID
      }),
      false
    );
  });
});

test('overrides that are not functions resolve to false without throwing', async () => {
  await assert.doesNotReject(async () => {
    assert.equal(await isPro({ readState: null }), false);
    assert.equal(await isPro({ readState: 'chrome.storage.local' }), false);
    assert.equal(await isPro({ readState: {} }), false);
    assert.equal(await isPro(null), false);
    assert.equal(await isPro('pro'), false);
  });
});

test('a stored highest iat that is not a number resolves to false without throwing', async () => {
  const token = await issueToken(issuer.privateKey);

  for (const highestIat of ['42', null, {}, NaN, -1, 1.5]) {
    assert.equal(await gate({ token, highestIat }), false);
  }
});

test('no argument and no chrome global resolves to false without throwing', async () => {
  assert.equal('chrome' in globalThis, false, 'this test requires a chrome-free global');

  await assert.doesNotReject(async () => {
    assert.equal(await isPro(), false);
  });
});

test('the default reader reads both keys from chrome.storage.local', async () => {
  const requestedKeys = [];
  const token = await issueToken(issuer.privateKey);

  const restore = installChromeStorage({
    get: (keys, callback) => {
      requestedKeys.push(keys);
      callback({ license: token, licenseHighestIat: 0 });
    }
  });

  try {
    assert.equal(
      await isPro({ publicKey: issuer.publicKeyBase64Url, productId: PRODUCT_ID, now: NOW }),
      true
    );
  } finally {
    restore();
  }

  assert.deepEqual(requestedKeys, [['license', 'licenseHighestIat']]);
});

test('the default writer persists the highest iat through chrome.storage.local', async () => {
  const written = [];
  const token = await issueToken(issuer.privateKey, defaultClaims({ iat: 77 }));

  const restore = installChromeStorage({
    get: (keys, callback) => callback({ license: token }),
    set: (items, callback) => {
      written.push(items);
      callback();
    }
  });

  try {
    assert.equal(
      await isPro({ publicKey: issuer.publicKeyBase64Url, productId: PRODUCT_ID, now: NOW }),
      true
    );
  } finally {
    restore();
  }

  assert.deepEqual(written, [{ licenseHighestIat: 77 }]);
});

test('the shipped public key is a placeholder, so production resolves to false', async () => {
  const token = await issueToken(issuer.privateKey);

  const restore = installChromeStorage({
    get: (keys, callback) => callback({ license: token })
  });

  try {
    await assert.doesNotReject(async () => {
      assert.equal(await isPro(), false);
    });
  } finally {
    restore();
  }
});

test('the default reader resolves to false when the keys are absent from storage', async () => {
  const restore = installChromeStorage({ get: (keys, callback) => callback({}) });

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
