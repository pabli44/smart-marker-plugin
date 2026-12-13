import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LICENSE_TOKEN_PREFIX,
  SUPPORTED_LICENSE_VERSION,
  verifyLicenseToken
} from '../src/shared/license.js';

import {
  buildToken,
  defaultClaims,
  generateKeyPair,
  issueToken,
  toBase64Url
} from './support/license-fixtures.js';

const PRODUCT_ID = 'smart-marker-pro';
const NOW = 1800000000;

const issuer = await generateKeyPair();
const foreign = await generateKeyPair();

/**
 * Verifies a token with the issuer public key and sensible defaults.
 *
 * @param {string} token
 * @param {Object} [overrides]
 * @returns {Promise<{ok: boolean, reason?: string, claims?: Object, iat?: number}>}
 */
function verify(token, overrides = {}) {
  return verifyLicenseToken(token, {
    publicKey: issuer.publicKeyBase64Url,
    productId: PRODUCT_ID,
    blocklist: [],
    now: NOW,
    highestVerifiedIat: 0,
    ...overrides
  });
}

/**
 * Asserts a rejection with an exact machine-readable reason.
 *
 * @param {Promise<Object>} result
 * @param {string} reason
 */
async function assertRejected(result, reason) {
  const outcome = await result;

  assert.equal(outcome.ok, false);
  assert.equal(outcome.reason, reason);
  assert.equal(typeof outcome.reason, 'string');
}

test('the token prefix and the supported version are the documented constants', () => {
  assert.equal(LICENSE_TOKEN_PREFIX, 'SMK');
  assert.equal(SUPPORTED_LICENSE_VERSION, 1);
});

test('a well-formed token from the right key is accepted', async () => {
  const claims = defaultClaims();
  const outcome = await verify(await issueToken(issuer.privateKey, claims));

  assert.equal(outcome.ok, true);
  assert.equal(outcome.reason, undefined);
  assert.equal(outcome.iat, claims.iat);
  assert.deepEqual(outcome.claims, claims);
});

test('a token without an expiry is accepted', async () => {
  const { exp, ...claims } = defaultClaims();

  assert.equal((await verify(await issueToken(issuer.privateKey, claims))).ok, true);
});

test('a token without an order id is accepted', async () => {
  const { oid, ...claims } = defaultClaims();

  assert.equal((await verify(await issueToken(issuer.privateKey, claims))).ok, true);
});

test('the signature covers the exact payload bytes, not a re-serialized object', async () => {
  const claims = defaultClaims();
  const payloadBytes = new TextEncoder().encode(JSON.stringify(claims));
  const signature = new Uint8Array(
    await (await import('node:crypto')).webcrypto.subtle.sign(
      { name: 'Ed25519' },
      issuer.privateKey,
      payloadBytes
    )
  );

  // Same claims, re-serialized with different key order and spacing: the bytes differ, so the
  // signature must not verify. A verifier that re-serialized a parsed object would accept this.
  const reSerialized = new TextEncoder().encode(JSON.stringify({ ...claims }, null, 1));
  const token = `${LICENSE_TOKEN_PREFIX}.${toBase64Url(reSerialized)}.${toBase64Url(signature)}`;

  await assertRejected(verify(token), 'bad-signature');
  assert.equal(
    (
      await verify(
        `${LICENSE_TOKEN_PREFIX}.${toBase64Url(payloadBytes)}.${toBase64Url(signature)}`
      )
    ).ok,
    true
  );
});

test('a tampered payload is rejected', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims());
  const [prefix, payload, signature] = token.split('.');
  const tampered = toBase64Url(
    new TextEncoder().encode(JSON.stringify(defaultClaims({ oid: 'order-2' })))
  );

  await assertRejected(verify(`${prefix}.${tampered}.${signature}`), 'bad-signature');
});

test('a token signed by a foreign key is rejected', async () => {
  const token = await issueToken(foreign.privateKey);

  await assertRejected(verify(token), 'bad-signature');
});

test('a signature that is not 64 bytes is rejected', async () => {
  const token = await issueToken(issuer.privateKey);
  const [prefix, payload, signature] = token.split('.');
  const truncated = toBase64Url(new Uint8Array(10).fill(7));

  await assertRejected(verify(`${prefix}.${payload}.${truncated}`), 'bad-signature');
  await assertRejected(verify(`${prefix}.${payload}.${signature.slice(0, 20)}`), 'bad-signature');
  await assertRejected(verify(`${prefix}.${payload}.`), 'bad-encoding');
});

test('a wrong product id is rejected', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ pid: 'other-product' }));

  await assertRejected(verify(token), 'product-mismatch');
});

test('a wrong version is rejected', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ v: 2 }));

  await assertRejected(verify(token), 'unsupported-version');
});

test('an expired token is rejected', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ exp: NOW - 1 }));

  await assertRejected(verify(token), 'expired');
});

test('a token expiring exactly now is rejected', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ exp: NOW }));

  await assertRejected(verify(token), 'expired');
});

test('a token whose expiry is one second away is accepted', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ exp: NOW + 1 }));

  assert.equal((await verify(token)).ok, true);
});

test('a blocked order id is rejected', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ oid: 'order-42' }));

  await assertRejected(verify(token, { blocklist: ['order-42'] }), 'revoked');
});

test('an order id absent from the blocklist is accepted', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ oid: 'order-42' }));

  assert.equal((await verify(token, { blocklist: ['order-1'] })).ok, true);
});

test('a clock rolled back below the highest verified iat is rejected', async () => {
  // A token was verified when the clock read NOW, so the guard holds NOW. The clock now reads an
  // earlier time, which is exactly the rollback the guard exists to catch.
  const token = await issueToken(issuer.privateKey, defaultClaims({ iat: NOW }));

  await assertRejected(
    verify(token, { now: NOW - 5000, highestVerifiedIat: NOW }),
    'clock-rollback'
  );
});

test('a clock equal to the highest verified iat is accepted', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ iat: NOW }));

  assert.equal((await verify(token, { highestVerifiedIat: NOW })).ok, true);
});

test('a token issued after the highest verified iat is accepted', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ iat: NOW + 1000 }));

  assert.equal((await verify(token, { highestVerifiedIat: NOW })).ok, true);
});

test('the wrong number of parts is rejected', async () => {
  const token = await issueToken(issuer.privateKey);
  const [prefix, payload, signature] = token.split('.');

  await assertRejected(verify(`${prefix}.${payload}`), 'malformed-token');
  await assertRejected(verify(`${prefix}.${payload}.${signature}.extra`), 'malformed-token');
  await assertRejected(verify(prefix), 'malformed-token');
  await assertRejected(verify(''), 'missing-token');
});

test('the wrong prefix is rejected', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims(), 'OTHER');

  await assertRejected(verify(token), 'bad-prefix');
  await assertRejected(verify((await issueToken(issuer.privateKey)).toLowerCase()), 'bad-prefix');
});

test('characters outside the base64url alphabet are rejected', async () => {
  const token = await issueToken(issuer.privateKey);
  const [prefix, payload, signature] = token.split('.');

  await assertRejected(verify(`${prefix}.${payload}\n.${signature}`), 'bad-encoding');
  await assertRejected(verify(`${prefix}.${payload} .${signature}`), 'bad-encoding');
  await assertRejected(verify(`${prefix}.${payload}=.${signature}`), 'bad-encoding');
  await assertRejected(verify(`${prefix}.${payload}+.${signature}`), 'bad-encoding');
  await assertRejected(verify(`${prefix}.${payload}/.${signature}`), 'bad-encoding');
  await assertRejected(verify(`${prefix}.${payload}.${signature}\n`), 'bad-encoding');
  await assertRejected(verify(`${prefix}.${payload.slice(0, 10)}=.${signature}`), 'bad-encoding');
});

test('a substituted character outside the base64url alphabet is rejected as bad-encoding', async () => {
  // Substituted, not appended: appending changes the segment length, and a length-preserving
  // substitution is the case where a decoder that only checks trailing bits would silently produce
  // garbage bytes and report a signature failure instead of an encoding failure.
  const token = await issueToken(issuer.privateKey);
  const [prefix, payload, signature] = token.split('.');

  for (const char of [' ', '\n', '\t', '=', '+', '/', '!']) {
    const payloadMiddle = Math.floor(payload.length / 2);
    const signatureMiddle = Math.floor(signature.length / 2);

    await assertRejected(
      verify(`${prefix}.${payload.slice(0, payloadMiddle)}${char}${payload.slice(payloadMiddle + 1)}.${signature}`),
      'bad-encoding'
    );
    await assertRejected(
      verify(`${prefix}.${payload}.${signature.slice(0, signatureMiddle)}${char}${signature.slice(signatureMiddle + 1)}`),
      'bad-encoding'
    );
  }
});

test('an empty payload segment is rejected', async () => {
  const token = await issueToken(issuer.privateKey);
  const [prefix, , signature] = token.split('.');

  await assertRejected(verify(`${prefix}..${signature}`), 'bad-encoding');
});

test('a payload that is not JSON is rejected', async () => {
  const token = await buildToken(new TextEncoder().encode('not json'), issuer.privateKey);

  await assertRejected(verify(token), 'bad-payload');
});

test('a payload that is not a JSON object is rejected', async () => {
  for (const body of ['[]', 'null', '"string"', '42']) {
    const token = await buildToken(new TextEncoder().encode(body), issuer.privateKey);

    await assertRejected(verify(token), 'bad-payload');
  }
});

test('a payload missing or mistyping a required claim is rejected', async () => {
  const cases = [
    defaultClaims({ v: undefined }),
    defaultClaims({ v: '1' }),
    defaultClaims({ pid: undefined }),
    defaultClaims({ pid: '' }),
    defaultClaims({ pid: 7 }),
    defaultClaims({ iat: undefined }),
    defaultClaims({ iat: -1 }),
    defaultClaims({ iat: 1.5 }),
    defaultClaims({ iat: '1700000000' }),
    defaultClaims({ exp: 'soon' }),
    defaultClaims({ exp: null }),
    defaultClaims({ oid: 42 })
  ];

  for (const claims of cases) {
    const token = await issueToken(issuer.privateKey, claims);

    await assertRejected(verify(token), 'bad-payload');
  }
});

test('an absent highest verified iat disables the clock guard', async () => {
  const token = await issueToken(issuer.privateKey, defaultClaims({ iat: NOW }));

  assert.equal((await verify(token, { highestVerifiedIat: undefined })).ok, true);
});

test('a stored highest verified iat that is not a non-negative integer is rejected', async () => {
  const token = await issueToken(issuer.privateKey);

  for (const highestVerifiedIat of [null, '42', {}, [], NaN, -1, 1.5, Infinity]) {
    await assertRejected(verify(token, { highestVerifiedIat }), 'invalid-clock-guard');
  }
});

test('a blocklist that is not an array of strings is rejected', async () => {
  const token = await issueToken(issuer.privateKey);

  for (const blocklist of ['order-1', null, 42, [42], {}]) {
    await assertRejected(verify(token, { blocklist }), 'invalid-config');
  }
});

test('a now value that is not a non-negative integer is rejected', async () => {
  const token = await issueToken(issuer.privateKey);

  for (const now of [undefined, null, '1800000000', -1, 1.5, NaN]) {
    await assertRejected(verify(token, { now }), 'invalid-config');
  }
});

test('an absent or non-string token is rejected', async () => {
  for (const token of [undefined, null, 42, {}, [], true]) {
    await assertRejected(verify(token), 'missing-token');
  }
});

test('a missing public key or product id is rejected', async () => {
  const token = await issueToken(issuer.privateKey);

  await assertRejected(verify(token, { publicKey: undefined }), 'invalid-config');
  await assertRejected(verify(token, { publicKey: '' }), 'invalid-config');
  await assertRejected(verify(token, { productId: undefined }), 'invalid-config');
  await assertRejected(verify(token, { productId: '' }), 'invalid-config');
});

test('a public key that is not 32 raw bytes is rejected', async () => {
  const token = await issueToken(issuer.privateKey);

  await assertRejected(verify(token, { publicKey: toBase64Url(new Uint8Array(4)) }), 'invalid-config');
});

test('an unavailable WebCrypto implementation is rejected without throwing', async () => {
  const token = await issueToken(issuer.privateKey);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');

  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });

  try {
    await assert.doesNotReject(async () => {
      await assertRejected(verify(token), 'crypto-unavailable');
    });
  } finally {
    if (descriptor) {
      Object.defineProperty(globalThis, 'crypto', descriptor);
    }
  }
});

test('garbage input never throws and always yields a string reason', async () => {
  const garbage = [
    'a.b.c',
    '...',
    'SMK..',
    'SMK.%%%.%%%',
    'SMK.AAAA',
    `SMK.${'A'.repeat(4096)}.${'A'.repeat(4096)}`,
    'SMK.é.é',
    'SMK.A.A.A'
  ];

  for (const token of garbage) {
    const outcome = await verify(token);

    assert.equal(outcome.ok, false);
    assert.equal(typeof outcome.reason, 'string');
    assert.ok(outcome.reason.length > 0);
  }
});

test('the module verifies without any chrome global', async () => {
  assert.equal('chrome' in globalThis, false);

  assert.equal((await verify(await issueToken(issuer.privateKey))).ok, true);
});
