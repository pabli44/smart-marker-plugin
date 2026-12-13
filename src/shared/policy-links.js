// @ts-check

/**
 * Links to the policy pages shown to the user.
 *
 * The pages live in `docs/` and are published at one stable base URL. That base is the only thing
 * to change here: every link is derived from it.
 *
 * It is empty on purpose while the pages are not published. An empty base makes `buildPolicyLinks`
 * return `null`, and the side panel then hides the link row instead of offering dead links.
 */
export const POLICY_BASE_URL = '';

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

/** The links the side panel uses. `null` until `POLICY_BASE_URL` points at the published pages. */
export const POLICY_LINKS = buildPolicyLinks(POLICY_BASE_URL);
