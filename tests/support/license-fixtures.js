import { webcrypto } from 'node:crypto';

/**
 * Test-only helpers for the signed license key module.
 *
 * Nothing here contains key material: every key pair is generated at runtime and thrown away when
 * the process exits. There is deliberately no private key, seed or secret constant in this file.
 */

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/**
 * The WebCrypto implementation used to generate and sign test tokens.
 *
 * The module under test reads the global `crypto.subtle`; in Node both point at the same
 * implementation.
 */
export const subtle = webcrypto.subtle;

/**
 * Encodes bytes as unpadded base64url.
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function toBase64Url(bytes) {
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
 * Generates a throwaway Ed25519 key pair.
 *
 * @returns {Promise<{privateKey: CryptoKey, publicKeyBase64Url: string}>}
 */
export async function generateKeyPair() {
  const pair = await subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const raw = new Uint8Array(await subtle.exportKey('raw', pair.publicKey));

  return { privateKey: pair.privateKey, publicKeyBase64Url: toBase64Url(raw) };
}

/**
 * The claims a well-formed token carries by default.
 *
 * @param {Object} [overrides]
 * @returns {Object}
 */
export function defaultClaims(overrides = {}) {
  return {
    v: 1,
    pid: 'smart-marker-pro',
    iat: 1700000000,
    exp: 2000000000,
    oid: 'order-1',
    ...overrides
  };
}

/**
 * Builds a token from exact payload bytes and a signature over those same bytes.
 *
 * @param {Uint8Array} payloadBytes
 * @param {CryptoKey} privateKey
 * @param {string} [prefix]
 * @returns {Promise<string>}
 */
export async function buildToken(payloadBytes, privateKey, prefix = 'SMK') {
  const signature = new Uint8Array(await subtle.sign({ name: 'Ed25519' }, privateKey, payloadBytes));

  return `${prefix}.${toBase64Url(payloadBytes)}.${toBase64Url(signature)}`;
}

/**
 * Signs a claims object the way an issuer would: serialize once, sign those exact bytes.
 *
 * @param {CryptoKey} privateKey
 * @param {Object} [claims]
 * @param {string} [prefix]
 * @returns {Promise<string>}
 */
export async function issueToken(privateKey, claims = defaultClaims(), prefix = 'SMK') {
  return buildToken(new TextEncoder().encode(JSON.stringify(claims)), privateKey, prefix);
}
