/**
 * SmartMarker - Signed license key verification
 *
 * D2 resolved the license mechanism as signed offline keys: an Ed25519 signature over the exact
 * payload bytes of a token, verified locally with WebCrypto. No database, no server, no account and
 * no network request at verification time, so the promise "No data is sent to external servers"
 * survives.
 *
 * The token format is `<PREFIX>.<base64url(payloadBytes)>.<base64url(signature)>`, and the
 * signature covers those exact bytes. This module therefore verifies the bytes it decoded and never
 * re-serializes a parsed object: an issuer and a verifier that both re-serialize can drift on key
 * order, spacing or number formatting, and a token would then be rejected for a reason that has
 * nothing to do with tampering.
 *
 * This module is pure. It takes the public key, the product id, the revocation blocklist, the
 * current time and the highest already-verified `iat` as parameters, so it can be tested without a
 * `chrome` global and without storage. It imports nothing and never touches `chrome`.
 *
 * Every failure resolves to `{ ok: false, reason }` with a machine-readable reason. Nothing here
 * throws, because a broken gate must degrade to the free tier rather than break the extension.
 *
 * A token is never logged, and its payload is never logged either: a license key is a bearer
 * secret for the Pro features.
 */

/** Fixed marker at the start of every token. A token with any other prefix is not ours. */
export const LICENSE_TOKEN_PREFIX = 'SMK';

/** Payload schema version this verifier understands. */
export const SUPPORTED_LICENSE_VERSION = 1;

/** Length of an Ed25519 signature in bytes. */
const SIGNATURE_BYTE_LENGTH = 64;

/** Length of a raw Ed25519 public key in bytes. */
const PUBLIC_KEY_BYTE_LENGTH = 32;

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

/**
 * Rejection reasons. Machine-readable strings, so a caller can branch without parsing prose.
 *
 * - `missing-token`: the token is absent or is not a non-empty string.
 * - `malformed-token`: the token does not have exactly three dot-separated parts.
 * - `bad-prefix`: the first part is not `SMK`.
 * - `bad-encoding`: a segment is empty, holds characters outside the base64url alphabet, or is not
 *   canonical base64url. `atob` is not used precisely because it silently skips ASCII whitespace.
 * - `bad-signature`: the signature is not 64 bytes, or it does not verify over the payload bytes.
 *   A foreign key and a tampered payload both land here.
 * - `bad-payload`: the payload is not UTF-8 JSON object with well-typed claims.
 * - `unsupported-version`: the payload version is not the one this verifier understands.
 * - `product-mismatch`: the payload product id is not this extension's product id.
 * - `expired`: `now` is at or past the expiry.
 * - `revoked`: the order id is in the shipped revocation blocklist.
 * - `clock-rollback`: `now` is below the highest `iat` already verified and stored.
 * - `invalid-clock-guard`: the stored highest `iat` is present but is not a non-negative integer.
 * - `invalid-config`: a caller-supplied parameter is missing or of the wrong shape.
 * - `crypto-unavailable`: WebCrypto, or Ed25519 in WebCrypto, is not available here.
 * - `internal-error`: an unexpected failure inside the verifier. It exists so that nothing reaches
 *   the caller as an exception; it should never appear in practice.
 */

/**
 * Decodes a strict unpadded base64url string.
 *
 * `atob` is deliberately avoided: it is lenient and skips ASCII whitespace, so a token with a line
 * break in it would still decode. Everything outside the alphabet, an empty string, a length that
 * cannot come from a base64 encoder, and non-canonical trailing bits are rejected here.
 *
 * @param {string} value
 * @returns {Uint8Array|null} the decoded bytes, or `null` when the input is not strict base64url
 */
function decodeBase64Url(value) {
  if (typeof value !== 'string' || value.length === 0) {
    return null;
  }

  if (!BASE64URL_PATTERN.test(value)) {
    return null;
  }

  // A base64 encoder never emits a length of 4n + 1.
  if (value.length % 4 === 1) {
    return null;
  }

  const bytes = [];
  let buffer = 0;
  let bits = 0;

  for (let index = 0; index < value.length; index += 1) {
    const digit = BASE64URL_ALPHABET.indexOf(value[index]);

    buffer = ((buffer << 6) | digit) & 0xffffff;
    bits += 6;

    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }

  // Leftover bits must be zero: a canonical encoder never leaves anything there, and accepting
  // them would let two different strings decode to the same bytes.
  if (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0) {
    return null;
  }

  return Uint8Array.from(bytes);
}

/**
 * Whether a value is a non-negative safe integer.
 *
 * @param {*} value
 * @returns {boolean}
 */
function isNonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

/**
 * Builds a rejection outcome.
 *
 * @param {string} reason
 * @returns {{ok: false, reason: string}}
 */
function reject(reason) {
  return { ok: false, reason };
}

/**
 * Parses and type-checks the claims carried by a payload.
 *
 * The payload is kept minimal on purpose: a version, the product id, an issued-at, an optional
 * expiry and an optional order id used for revocation. The buyer's email is not in the payload,
 * so a leaked token does not leak personal data.
 *
 * @param {Uint8Array} payloadBytes
 * @returns {{ok: true, claims: Object} | {ok: false, reason: string}}
 */
function parseClaims(payloadBytes) {
  let text;

  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(payloadBytes);
  } catch {
    return reject('bad-payload');
  }

  let parsed;

  try {
    parsed = JSON.parse(text);
  } catch {
    return reject('bad-payload');
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return reject('bad-payload');
  }

  const { v, pid, iat, exp, oid } = parsed;

  if (!Number.isSafeInteger(v) || typeof pid !== 'string' || pid.length === 0) {
    return reject('bad-payload');
  }

  if (!isNonNegativeInteger(iat)) {
    return reject('bad-payload');
  }

  // Optional claims are optional, not unchecked: a present-but-malformed value is a malformed
  // payload, not a claim the verifier may quietly ignore.
  if (exp !== undefined && !isNonNegativeInteger(exp)) {
    return reject('bad-payload');
  }

  if (oid !== undefined && typeof oid !== 'string') {
    return reject('bad-payload');
  }

  return { ok: true, claims: { v, pid, iat, exp, oid } };
}

/**
 * Imports a raw Ed25519 public key given as base64url.
 *
 * @param {string} publicKeyBase64Url
 * @returns {Promise<CryptoKey>}
 */
async function importPublicKey(publicKeyBase64Url) {
  const raw = decodeBase64Url(publicKeyBase64Url);

  if (!raw || raw.length !== PUBLIC_KEY_BYTE_LENGTH) {
    throw new Error('public key is not 32 raw bytes');
  }

  return globalThis.crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
}

/**
 * Verifies a signed license token.
 *
 * The signature is checked before any claim is trusted: the payload is only parsed once the bytes
 * are known to come from the issuer's key.
 *
 * @param {string} token `<PREFIX>.<base64url(payloadBytes)>.<base64url(signature)>`
 * @param {Object} options
 * @param {string} options.publicKey raw Ed25519 public key, base64url encoded
 * @param {string} options.productId product id this extension expects
 * @param {Array<string>} options.blocklist revoked order ids shipped with the extension
 * @param {number} options.now current time in seconds
 * @param {number} [options.highestVerifiedIat] highest `iat` already verified; `undefined` when
 *   nothing has been verified yet, which disables the clock guard
 * @returns {Promise<{ok: true, claims: Object, iat: number} | {ok: false, reason: string}>}
 */
export async function verifyLicenseToken(token, options = {}) {
  try {
    if (typeof token !== 'string' || token.length === 0) {
      return reject('missing-token');
    }

    const { publicKey, productId, blocklist, now, highestVerifiedIat } = options || {};

    if (
      typeof publicKey !== 'string' ||
      publicKey.length === 0 ||
      typeof productId !== 'string' ||
      productId.length === 0 ||
      !isNonNegativeInteger(now) ||
      !Array.isArray(blocklist) ||
      !blocklist.every((entry) => typeof entry === 'string')
    ) {
      return reject('invalid-config');
    }

    if (highestVerifiedIat !== undefined && !isNonNegativeInteger(highestVerifiedIat)) {
      return reject('invalid-clock-guard');
    }

    const parts = token.split('.');

    if (parts.length !== 3) {
      return reject('malformed-token');
    }

    const [prefix, payloadSegment, signatureSegment] = parts;

    if (prefix !== LICENSE_TOKEN_PREFIX) {
      return reject('bad-prefix');
    }

    const payloadBytes = decodeBase64Url(payloadSegment);
    const signatureBytes = decodeBase64Url(signatureSegment);

    if (!payloadBytes || !signatureBytes) {
      return reject('bad-encoding');
    }

    if (signatureBytes.length !== SIGNATURE_BYTE_LENGTH) {
      return reject('bad-signature');
    }

    const subtle = globalThis.crypto && globalThis.crypto.subtle;

    if (!subtle || typeof subtle.verify !== 'function') {
      return reject('crypto-unavailable');
    }

    let key;

    try {
      key = await importPublicKey(publicKey);
    } catch {
      return reject('invalid-config');
    }

    let signatureIsValid;

    try {
      signatureIsValid = await subtle.verify({ name: 'Ed25519' }, key, signatureBytes, payloadBytes);
    } catch {
      // A WebCrypto build without Ed25519 support throws here instead of returning false.
      return reject('crypto-unavailable');
    }

    if (signatureIsValid !== true) {
      return reject('bad-signature');
    }

    const parsed = parseClaims(payloadBytes);

    if (!parsed.ok) {
      return parsed;
    }

    const { claims } = parsed;

    if (claims.v !== SUPPORTED_LICENSE_VERSION) {
      return reject('unsupported-version');
    }

    if (claims.pid !== productId) {
      return reject('product-mismatch');
    }

    if (claims.exp !== undefined && now >= claims.exp) {
      return reject('expired');
    }

    if (claims.oid !== undefined && blocklist.includes(claims.oid)) {
      return reject('revoked');
    }

    if (highestVerifiedIat !== undefined && now < highestVerifiedIat) {
      return reject('clock-rollback');
    }

    return { ok: true, claims, iat: claims.iat };
  } catch {
    // Belt and braces: the gate must never see an exception from the verifier.
    return reject('internal-error');
  }
}
