#!/usr/bin/env node

/**
 * SmartMarker - license token issuer (development tool)
 *
 * `src/shared/license.js` verifies signed offline license tokens, but nothing in the repository
 * minted them. This tool is the missing half: it generates the Ed25519 key pair and signs tokens
 * the verifier accepts. It is a development tool, run by hand on a machine you control; it is not
 * part of the extension, it is not bundled, and it never runs in the browser.
 *
 * The private key is the whole security of the license mechanism: anyone holding it can mint Pro
 * tokens. It is written outside the repository with mode 0600, it is never printed, and the tool
 * warns loudly when the chosen path is inside the repository.
 *
 * The token format is imported, not re-declared: `LICENSE_TOKEN_PREFIX` and
 * `SUPPORTED_LICENSE_VERSION` come from `src/shared/license.js`, so the issuer and the verifier
 * cannot drift on the prefix or on the schema version.
 *
 * No network, no dependency, no build step.
 */

import { webcrypto } from 'node:crypto';
import { chmod, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { LICENSE_TOKEN_PREFIX, SUPPORTED_LICENSE_VERSION } from '../src/shared/license.js';

const subtle = webcrypto.subtle;

/**
 * Default product id.
 *
 * `src/shared/pro.js` does not export its `PRODUCT_ID` constant, so it cannot be imported here.
 * This default is therefore duplicated, and `tests/issue-license.test.js` asserts it still matches
 * the constant in `pro.js` so the duplication cannot drift silently.
 */
export const DEFAULT_PRODUCT_ID = 'smart-marker-pro';

/** Repository root, derived from this file's location (`tools/` sits one level below it). */
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const PKCS8_HEADER = '-----BEGIN PRIVATE KEY-----';
const PKCS8_FOOTER = '-----END PRIVATE KEY-----';

const USAGE = `Usage:
  node tools/issue-license.mjs --generate-key --key <path> [--force]
  node tools/issue-license.mjs --key <path> --order <id> [--expires <ISO date>] [--product <id>]

Flags:
  --generate-key        Create a new Ed25519 key pair and write the private half to --key.
  --key <path>          Path of the private key file (PKCS#8 PEM, mode 0600).
  --force               Overwrite an existing key file. Only meaningful with --generate-key.
  --order <id>          Order id carried by the token as the \`oid\` claim. Required for issuance.
  --expires <ISO date>  Optional expiry, for example 2027-01-01T00:00:00.000Z. Becomes \`exp\`.
  --product <id>        Product id carried as \`pid\`. Defaults to ${DEFAULT_PRODUCT_ID}.
  --help                Print this help.

The private key must never be committed. Keep it outside this repository.`;

/**
 * Encodes bytes as strict unpadded base64url.
 *
 * `src/shared/license.js` keeps its base64url decoder private and exports no encoder, so this tool
 * cannot reuse one: this encoder is a deliberate duplicate of the format the verifier accepts
 * (unpadded, URL-safe alphabet, no line breaks). The tests assert that a token minted here passes
 * the verifier, which is what keeps the duplicate honest.
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function encodeBase64Url(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError('encodeBase64Url expects a Uint8Array');
  }

  let output = '';

  for (let index = 0; index < bytes.length; index += 3) {
    const b0 = bytes[index];
    const b1 = bytes[index + 1];
    const b2 = bytes[index + 2];

    output += BASE64URL_ALPHABET[b0 >> 2];
    output += BASE64URL_ALPHABET[((b0 & 0x03) << 4) | ((b1 ?? 0) >> 4)];

    if (b1 !== undefined) {
      output += BASE64URL_ALPHABET[((b1 & 0x0f) << 2) | ((b2 ?? 0) >> 6)];
    }

    if (b2 !== undefined) {
      output += BASE64URL_ALPHABET[b2 & 0x3f];
    }
  }

  return output;
}

/**
 * Generates an Ed25519 key pair.
 *
 * @returns {Promise<{privateKey: CryptoKey, publicKeyBase64Url: string}>}
 */
export async function generateKeyPair() {
  const pair = await subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const raw = new Uint8Array(await subtle.exportKey('raw', pair.publicKey));

  return { privateKey: pair.privateKey, publicKeyBase64Url: encodeBase64Url(raw) };
}

/**
 * Exports a private key as a PKCS#8 PEM string.
 *
 * @param {CryptoKey} privateKey
 * @returns {Promise<string>}
 */
export async function exportPrivateKeyPem(privateKey) {
  const der = new Uint8Array(await subtle.exportKey('pkcs8', privateKey));
  const body = Buffer.from(der).toString('base64').replace(/(.{64})/g, '$1\n').trim();

  return `${PKCS8_HEADER}\n${body}\n${PKCS8_FOOTER}\n`;
}

/**
 * Imports a private key from a PKCS#8 PEM string.
 *
 * @param {string} pem
 * @returns {Promise<CryptoKey>}
 */
export async function importPrivateKeyPem(pem) {
  if (typeof pem !== 'string' || !pem.includes(PKCS8_HEADER) || !pem.includes(PKCS8_FOOTER)) {
    throw new Error('the file does not contain a PKCS#8 private key');
  }

  const body = pem.slice(pem.indexOf(PKCS8_HEADER) + PKCS8_HEADER.length, pem.indexOf(PKCS8_FOOTER));
  const der = new Uint8Array(Buffer.from(body.replace(/\s+/g, ''), 'base64'));

  return subtle.importKey('pkcs8', der, { name: 'Ed25519' }, false, ['sign']);
}

/**
 * Converts an ISO date string into whole seconds since the epoch.
 *
 * @param {string} expiresAt
 * @returns {number}
 */
function toExpirySeconds(expiresAt) {
  if (typeof expiresAt !== 'string' || expiresAt.trim().length === 0) {
    throw new TypeError('the expiry must be an ISO 8601 date string');
  }

  const milliseconds = Date.parse(expiresAt);

  if (!Number.isFinite(milliseconds)) {
    throw new TypeError(`the expiry "${expiresAt}" is not a valid ISO 8601 date`);
  }

  return Math.floor(milliseconds / 1000);
}

/**
 * Mints a signed license token.
 *
 * The payload is serialized once and those exact bytes are both signed and encoded into the token,
 * so the verifier never has to re-serialize anything: signing one serialization and shipping
 * another is the classic way a token gets rejected for a reason unrelated to tampering.
 *
 * @param {Object} options
 * @param {CryptoKey} options.privateKey Ed25519 private key with the `sign` usage
 * @param {string} options.orderId order id carried as `oid`
 * @param {string} [options.productId] product id carried as `pid`
 * @param {string} [options.expiresAt] ISO 8601 expiry, carried as `exp` when present
 * @param {number} [options.now] current time in seconds, carried as `iat`
 * @returns {Promise<string>} `<PREFIX>.<base64url(payloadBytes)>.<base64url(signature)>`
 */
export async function issueLicenseToken(options = {}) {
  const { privateKey, orderId, productId = DEFAULT_PRODUCT_ID, expiresAt, now } = options || {};

  if (typeof orderId !== 'string' || orderId.trim().length === 0) {
    throw new TypeError('the order id must be a non-empty string');
  }

  if (typeof productId !== 'string' || productId.trim().length === 0) {
    throw new TypeError('the product id must be a non-empty string');
  }

  if (!privateKey || privateKey.type !== 'private') {
    throw new TypeError('a private Ed25519 key is required');
  }

  const issuedAt = now === undefined ? Math.floor(Date.now() / 1000) : now;

  if (!Number.isSafeInteger(issuedAt) || issuedAt < 0) {
    throw new TypeError('the issue time must be a non-negative integer number of seconds');
  }

  const claims = { v: SUPPORTED_LICENSE_VERSION, pid: productId, iat: issuedAt };

  if (expiresAt !== undefined) {
    const expiry = toExpirySeconds(expiresAt);

    if (expiry <= issuedAt) {
      throw new Error('the expiry is in the past');
    }

    claims.exp = expiry;
  }

  claims.oid = orderId;

  const payloadBytes = new TextEncoder().encode(JSON.stringify(claims));
  const signature = new Uint8Array(await subtle.sign({ name: 'Ed25519' }, privateKey, payloadBytes));

  return `${LICENSE_TOKEN_PREFIX}.${encodeBase64Url(payloadBytes)}.${encodeBase64Url(signature)}`;
}

/**
 * Whether a path resolves inside this repository.
 *
 * @param {string} targetPath
 * @returns {boolean}
 */
function isInsideRepository(targetPath) {
  const relative = path.relative(REPO_ROOT, path.resolve(targetPath));

  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Parses `--flag value` and `--flag=value` arguments.
 *
 * @param {Array<string>} argv
 * @returns {{flags: Object, positional: Array<string>}}
 */
function parseArgs(argv) {
  const flags = {};
  const positional = [];
  const valued = new Set(['key', 'order', 'expires', 'product']);

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (!argument.startsWith('--')) {
      positional.push(argument);
      continue;
    }

    const body = argument.slice(2);
    const separator = body.indexOf('=');

    if (separator !== -1) {
      flags[body.slice(0, separator)] = body.slice(separator + 1);
      continue;
    }

    if (valued.has(body)) {
      const value = argv[index + 1];

      if (value === undefined || value.startsWith('--')) {
        throw new Error(`--${body} requires a value`);
      }

      flags[body] = value;
      index += 1;
      continue;
    }

    flags[body] = true;
  }

  return { flags, positional };
}

/**
 * Runs the CLI.
 *
 * @param {Array<string>} argv arguments after `node tools/issue-license.mjs`
 * @param {{stdout: (text: string) => void, stderr: (text: string) => void}} io
 * @returns {Promise<number>} process exit code
 */
export async function runCli(argv, io) {
  const { flags, positional } = parseArgs(argv);

  if (positional.length > 0) {
    io.stderr(`Unexpected argument: ${positional[0]}\n\n${USAGE}`);
    return 1;
  }

  if (flags.help === true) {
    io.stdout(USAGE);
    return 0;
  }

  const keyPath = flags.key;

  if (typeof keyPath !== 'string' || keyPath.length === 0) {
    io.stderr(`--key <path> is required.\n\n${USAGE}`);
    return 1;
  }

  if (isInsideRepository(keyPath)) {
    io.stderr(
      [
        'WARNING: the key path is inside this repository.',
        'A private key committed to a repository is the failure this tool exists to prevent.',
        'Generate the key outside the repository, for example --key ~/.smart-marker/issuer.key.',
        ''
      ].join('\n')
    );
  }

  if (flags['generate-key'] === true) {
    return generateKeyMode(keyPath, flags.force === true, io);
  }

  return issueMode(keyPath, flags, io);
}

/**
 * Key generation mode.
 *
 * @param {string} keyPath
 * @param {boolean} force
 * @param {{stdout: (text: string) => void, stderr: (text: string) => void}} io
 * @returns {Promise<number>}
 */
async function generateKeyMode(keyPath, force, io) {
  const resolved = path.resolve(keyPath);

  let exists = false;

  try {
    await stat(resolved);
    exists = true;
  } catch (error) {
    if (error.code !== 'ENOENT') {
      io.stderr(`Cannot inspect the key path ${resolved}: ${error.message}`);
      return 1;
    }
  }

  if (exists && !force) {
    io.stderr(`The key file ${resolved} already exists. Pass --force to overwrite it.`);
    return 1;
  }

  const { privateKey, publicKeyBase64Url } = await generateKeyPair();
  const pem = await exportPrivateKeyPem(privateKey);

  try {
    await writeFile(resolved, pem, { mode: 0o600, flag: exists ? 'w' : 'wx' });
    await chmod(resolved, 0o600);
  } catch (error) {
    io.stderr(`Cannot write the private key to ${resolved}: ${error.message}`);
    return 1;
  }

  io.stderr(
    [
      `Private key written to ${resolved} with mode 0600.`,
      'WARNING: this private key must never be committed, shared or emailed.',
      'Anyone holding it can mint license tokens for this extension.',
      `Public key (replace PUBLIC_KEY_PLACEHOLDER in src/shared/pro.js with this value):`,
      ''
    ].join('\n')
  );

  io.stdout(`${publicKeyBase64Url}\n`);

  return 0;
}

/**
 * Issuance mode.
 *
 * @param {string} keyPath
 * @param {Object} flags
 * @param {{stdout: (text: string) => void, stderr: (text: string) => void}} io
 * @returns {Promise<number>}
 */
async function issueMode(keyPath, flags, io) {
  const resolved = path.resolve(keyPath);

  let pem;

  try {
    pem = await readFile(resolved, 'utf8');
  } catch (error) {
    io.stderr(`Cannot read the key file ${resolved}: ${error.message}`);
    return 1;
  }

  let privateKey;

  try {
    privateKey = await importPrivateKeyPem(pem);
  } catch (error) {
    io.stderr(`The key file ${resolved} does not hold a usable PKCS#8 private key: ${error.message}`);
    return 1;
  }

  const orderId = flags.order;

  if (typeof orderId !== 'string' || orderId.length === 0) {
    io.stderr('--order <id> is required: a token without an order id cannot be revoked.');
    return 1;
  }

  try {
    const token = await issueLicenseToken({
      privateKey,
      orderId,
      productId: typeof flags.product === 'string' ? flags.product : DEFAULT_PRODUCT_ID,
      expiresAt: typeof flags.expires === 'string' ? flags.expires : undefined
    });

    io.stdout(`${token}\n`);

    return 0;
  } catch (error) {
    io.stderr(`Cannot issue the token: ${error.message}`);
    return 1;
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : undefined;

if (invokedPath === fileURLToPath(import.meta.url)) {
  let exitCode = 1;

  try {
    exitCode = await runCli(process.argv.slice(2), {
      stdout: (text) => process.stdout.write(text),
      stderr: (text) => process.stderr.write(`${text}\n`)
    });
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
  }

  process.exitCode = exitCode;
}
