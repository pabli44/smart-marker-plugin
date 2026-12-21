// @ts-check

/**
 * Where the pages the extension links to are published.
 *
 * `POLICY_BASE_URL` stays empty on purpose while the policy pages are not published yet. Every link
 * is built from it, and an empty value yields `null`, which makes the side panel hide that link
 * instead of pointing at a dead address. Filling it and publishing the pages is the entire switch.
 *
 * - `POLICY_BASE_URL` — the published `docs/` folder, holding the terms, privacy and refund pages.
 * - `CHECKOUT_URL` — the PayPal payment link where the licence is bought.
 */
export const POLICY_BASE_URL = 'https://pabli44.github.io/smart-marker-plugin';
export const CHECKOUT_URL = 'https://paypal.me/PabloVelilla/6USD';

/**
 * Builds the three policy URLs from the base they are published under.
 *
 * @param {string} baseUrl Base URL the policy pages are published under, with or without a trailing
 *   slash.
 * @returns {{ terms: string, privacy: string, refund: string } | null} The three policy URLs, or
 *   `null` when there is no base URL to build them from.
 */
export function buildPolicyLinks(baseUrl) {
  const base = String(baseUrl ?? '')
    .trim()
    .replace(/\/+$/, '');

  if (!base) {
    return null;
  }

  return {
    terms: `${base}/terms.html`,
    privacy: `${base}/privacy.html`,
    refund: `${base}/refund-policy.html`
  };
}

/**
 * Normalizes the checkout URL, or returns `null` when there is nothing usable to link to.
 *
 * Only absolute `http:` and `https:` addresses are accepted. The value ends up in an `href`, so
 * anything else — a `javascript:` payload, a relative path, plain text — is rejected rather than
 * built into a link the user might click.
 *
 * @param {string} checkoutUrl Candidate checkout URL.
 * @returns {string | null} The normalized URL, or `null` when it cannot be used as a link.
 */
export function buildCheckoutLink(checkoutUrl) {
  const candidate = String(checkoutUrl ?? '').trim();

  if (!candidate) {
    return null;
  }

  try {
    const parsed = new URL(candidate);

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

/** The links the side panel uses. `null` until the corresponding constant is filled. */
export const POLICY_LINKS = buildPolicyLinks(POLICY_BASE_URL);
export const CHECKOUT_LINK = buildCheckoutLink(CHECKOUT_URL);
