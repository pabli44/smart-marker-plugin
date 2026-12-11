import test from 'node:test';
import assert from 'node:assert/strict';

import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import {
  LICENSE_TOKEN_PREFIX,
  SUPPORTED_LICENSE_VERSION,
  verifyLicenseToken
} from '../src/shared/license.js';

import {
  DEFAULT_PRODUCT_ID,
  encodeBase64Url,
  exportPrivateKeyPem,
  generateKeyPair,
  importPrivateKeyPem,
  issueLicenseToken
} from '../tools/issue-license.mjs';

const run = promisify(execFile);

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const TOOL_PATH = path.join(REPO_ROOT, 'tools', 'issue-license.mjs');

const NOW = 1800000000;

/**
 * Verifies a token against a public key with sensible defaults.
 *
 * @param {string} token
 * @param {string} publicKeyBase64Url
 * @param {Object} [overrides]
 * @returns {Promise<Object>}
 */
function verify(token, publicKeyBase64Url, overrides = {}) {
  return verifyLicenseToken(token, {
    publicKey: publicKeyBase64Url,
    productId: DEFAULT_PRODUCT_ID,
    blocklist: [],
    now: NOW,
    ...overrides
  });
}

/**
 * Decodes a base64url segment into bytes.
 *
 * @param {string} segment
 * @returns {Uint8Array}
 */
function decodeSegment(segment) {
  return new Uint8Array(Buffer.from(segment, 'base64url'));
}

test('the tool default product id matches the one shipped in pro.js', async () => {
  const source = await readFile(path.join(REPO_ROOT, 'src', 'shared', 'pro.js'), 'utf8');

  assert.ok(
    source.includes(`const PRODUCT_ID = '${DEFAULT_PRODUCT_ID}';`),
    'the issuer default product id drifted from src/shared/pro.js'
  );
});

test('a minted token verifies through verifyLicenseToken with the expected claims', async () => {
  const issuer = await generateKeyPair();

  const token = await issueLicenseToken({
    privateKey: issuer.privateKey,
    orderId: 'order-42',
    now: NOW
  });

  const outcome = await verify(token, issuer.publicKeyBase64Url);

  assert.equal(outcome.ok, true);
  assert.equal(outcome.reason, undefined);
  assert.equal(outcome.iat, NOW);
  assert.deepEqual(outcome.claims, {
    v: SUPPORTED_LICENSE_VERSION,
    pid: DEFAULT_PRODUCT_ID,
    iat: NOW,
    exp: undefined,
    oid: 'order-42'
  });
});

test('a minted token carries no exp claim unless an expiry was given', async () => {
  const issuer = await generateKeyPair();
  const token = await issueLicenseToken({ privateKey: issuer.privateKey, orderId: 'order-1', now: NOW });
  const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));

  assert.equal('exp' in payload, false);
  assert.equal(payload.v, SUPPORTED_LICENSE_VERSION);
});

test('a minted token uses the imported prefix', async () => {
  const issuer = await generateKeyPair();
  const token = await issueLicenseToken({ privateKey: issuer.privateKey, orderId: 'order-1', now: NOW });

  assert.equal(token.split('.')[0], LICENSE_TOKEN_PREFIX);
  assert.equal(token.split('.').length, 3);
});

test('a minted token with an expiry is rejected as expired once now is past it', async () => {
  const issuer = await generateKeyPair();

  const token = await issueLicenseToken({
    privateKey: issuer.privateKey,
    orderId: 'order-7',
    now: NOW,
    expiresAt: '2028-01-01T00:00:00.000Z'
  });

  const expiry = Math.floor(Date.parse('2028-01-01T00:00:00.000Z') / 1000);

  const before = await verify(token, issuer.publicKeyBase64Url, { now: expiry - 1 });
  const at = await verify(token, issuer.publicKeyBase64Url, { now: expiry });
  const after = await verify(token, issuer.publicKeyBase64Url, { now: expiry + 1 });

  assert.equal(before.ok, true);
  assert.equal(at.ok, false);
  assert.equal(at.reason, 'expired');
  assert.equal(after.ok, false);
  assert.equal(after.reason, 'expired');
});

test('a token minted for a different product id is rejected as product-mismatch', async () => {
  const issuer = await generateKeyPair();

  const token = await issueLicenseToken({
    privateKey: issuer.privateKey,
    orderId: 'order-9',
    now: NOW,
    productId: 'smart-marker-team'
  });

  const outcome = await verify(token, issuer.publicKeyBase64Url);

  assert.equal(outcome.ok, false);
  assert.equal(outcome.reason, 'product-mismatch');
});

test('the generated public key is 32 raw base64url bytes and signs verifiable tokens', async () => {
  const issuer = await generateKeyPair();
  const raw = decodeSegment(issuer.publicKeyBase64Url);

  assert.equal(raw.length, 32);
  assert.match(issuer.publicKeyBase64Url, /^[A-Za-z0-9_-]+$/);
  assert.equal(encodeBase64Url(raw), issuer.publicKeyBase64Url);

  const token = await issueLicenseToken({ privateKey: issuer.privateKey, orderId: 'order-3', now: NOW });
  const outcome = await verify(token, issuer.publicKeyBase64Url);

  assert.equal(outcome.ok, true);
});

test('a token minted by a foreign key is rejected as bad-signature', async () => {
  const issuer = await generateKeyPair();
  const foreign = await generateKeyPair();

  const token = await issueLicenseToken({ privateKey: foreign.privateKey, orderId: 'order-3', now: NOW });
  const outcome = await verify(token, issuer.publicKeyBase64Url);

  assert.equal(outcome.ok, false);
  assert.equal(outcome.reason, 'bad-signature');
});

test('the issuer refuses an empty or non-string order id', async () => {
  const issuer = await generateKeyPair();
  const mint = (orderId) => issueLicenseToken({ privateKey: issuer.privateKey, orderId, now: NOW });

  await assert.rejects(() => mint(''), /order id/i);
  await assert.rejects(() => mint('   '), /order id/i);
  await assert.rejects(() => mint(undefined), /order id/i);
  await assert.rejects(() => mint(null), /order id/i);
  await assert.rejects(() => mint(42), /order id/i);
  await assert.rejects(() => mint({}), /order id/i);
});

test('the issuer refuses an invalid or already past expiry', async () => {
  const issuer = await generateKeyPair();
  const mint = (expiresAt) =>
    issueLicenseToken({ privateKey: issuer.privateKey, orderId: 'order-1', now: NOW, expiresAt });

  await assert.rejects(() => mint('not-a-date'), /expiry/i);
  await assert.rejects(() => mint('2020-01-01T00:00:00.000Z'), /past/i);
  await assert.rejects(() => mint(12345), /expiry/i);
});

test('the issuer refuses an empty or non-string product id', async () => {
  const issuer = await generateKeyPair();
  const mint = (productId) =>
    issueLicenseToken({ privateKey: issuer.privateKey, orderId: 'order-1', now: NOW, productId });

  await assert.rejects(() => mint(''), /product id/i);
  await assert.rejects(() => mint(null), /product id/i);
});

test('the shipped payload bytes are exactly the signed bytes', async () => {
  const issuer = await generateKeyPair();

  const token = await issueLicenseToken({
    privateKey: issuer.privateKey,
    orderId: 'order-5',
    now: NOW,
    expiresAt: '2030-06-01T12:00:00.000Z'
  });

  const [, payloadSegment, signatureSegment] = token.split('.');
  const payloadBytes = decodeSegment(payloadSegment);

  // The bytes that travel in the token, re-serialized, must be byte-identical to what was signed.
  const reserialized = new TextEncoder().encode(JSON.stringify(JSON.parse(Buffer.from(payloadBytes).toString('utf8'))));

  assert.deepEqual(reserialized, payloadBytes);
  assert.equal(encodeBase64Url(payloadBytes), payloadSegment);
  assert.equal(decodeSegment(signatureSegment).length, 64);

  const outcome = await verify(token, issuer.publicKeyBase64Url);

  assert.equal(outcome.ok, true);
});

test('a private key survives a PEM round trip and still mints verifiable tokens', async () => {
  const issuer = await generateKeyPair();
  const pem = await exportPrivateKeyPem(issuer.privateKey);
  const reimported = await importPrivateKeyPem(pem);

  const token = await issueLicenseToken({ privateKey: reimported, orderId: 'order-8', now: NOW });
  const outcome = await verify(token, issuer.publicKeyBase64Url);

  assert.equal(outcome.ok, true);
  assert.match(pem, /^-----BEGIN PRIVATE KEY-----/);
});

/**
 * Runs the CLI and always resolves, so a non-zero exit code can be asserted on.
 *
 * @param {Array<string>} args
 * @returns {Promise<{code: number, stdout: string, stderr: string}>}
 */
async function runTool(args) {
  try {
    const result = await run(process.execPath, [TOOL_PATH, ...args]);

    return { code: 0, stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

test('the CLI generates a 0600 key file, prints the public key, and refuses to overwrite it', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'smk-issue-'));
  const keyPath = path.join(directory, 'issuer.key');

  const first = await runTool(['--generate-key', '--key', keyPath]);

  assert.equal(first.code, 0);
  assert.match(first.stdout.trim(), /^[A-Za-z0-9_-]+$/);
  assert.match(first.stderr, /never be committed/i);
  assert.doesNotMatch(first.stdout, /BEGIN PRIVATE KEY/);
  assert.doesNotMatch(first.stderr, /BEGIN PRIVATE KEY/);

  const raw = decodeSegment(first.stdout.trim());

  assert.equal(raw.length, 32);
  assert.equal((await stat(keyPath)).mode & 0o777, 0o600);

  const again = await runTool(['--generate-key', '--key', keyPath]);

  assert.notEqual(again.code, 0);
  assert.match(again.stderr, /already exists/i);

  const forced = await runTool(['--generate-key', '--key', keyPath, '--force']);

  assert.equal(forced.code, 0);
  assert.notEqual(forced.stdout.trim(), first.stdout.trim());
});

test('the CLI mints one token on stdout that verifies against the generated public key', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'smk-issue-'));
  const keyPath = path.join(directory, 'issuer.key');

  const generated = await runTool(['--generate-key', '--key', keyPath]);
  const publicKey = generated.stdout.trim();

  const issued = await runTool([
    '--key',
    keyPath,
    '--order',
    'cli-order-1',
    '--expires',
    '2030-01-01T00:00:00.000Z'
  ]);

  assert.equal(issued.code, 0);

  const token = issued.stdout.trim();

  assert.equal(token.split('\n').length, 1);

  const outcome = await verify(token, publicKey, { now: Math.floor(Date.now() / 1000) });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.claims.oid, 'cli-order-1');
  assert.equal(outcome.claims.pid, DEFAULT_PRODUCT_ID);
});

test('the CLI fails with a non-zero exit code on a missing key file', async () => {
  const result = await runTool(['--key', path.join(tmpdir(), 'smk-does-not-exist.key'), '--order', 'x']);

  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /key file/i);
  assert.equal(result.stdout.trim(), '');
});

test('the CLI fails with a non-zero exit code on a missing order id', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'smk-issue-'));
  const keyPath = path.join(directory, 'issuer.key');

  await runTool(['--generate-key', '--key', keyPath]);

  const result = await runTool(['--key', keyPath]);

  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /order/i);
});

test('the CLI fails with a non-zero exit code on an expiry in the past', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'smk-issue-'));
  const keyPath = path.join(directory, 'issuer.key');

  await runTool(['--generate-key', '--key', keyPath]);

  const result = await runTool(['--key', keyPath, '--order', 'x', '--expires', '2020-01-01T00:00:00.000Z']);

  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /past/i);
});

test('the CLI warns loudly when the key path is inside the repository', async () => {
  const keyPath = path.join(REPO_ROOT, 'keys', 'issuer.key');

  const result = await runTool(['--key', keyPath, '--order', 'x']);

  assert.match(result.stderr, /inside this repository/i);
  assert.notEqual(result.code, 0);
});

test('the CLI refuses a key file that does not hold a private key', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'smk-issue-'));
  const keyPath = path.join(directory, 'not-a-key.key');

  await writeFile(keyPath, 'this is not a key\n', { mode: 0o600 });

  const result = await runTool(['--key', keyPath, '--order', 'x']);

  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /private key/i);
});
