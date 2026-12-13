// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildPolicyLinks, POLICY_BASE_URL, POLICY_LINKS } from '../src/shared/policy-links.js';

test('returns null when there is no base URL', () => {
  assert.equal(buildPolicyLinks(''), null);
  assert.equal(buildPolicyLinks('   '), null);
  assert.equal(buildPolicyLinks(null), null);
  assert.equal(buildPolicyLinks(undefined), null);
});

test('builds the three policy URLs from the base', () => {
  assert.deepEqual(buildPolicyLinks('https://example.test/smart-marker'), {
    terms: 'https://example.test/smart-marker/terms.html',
    privacy: 'https://example.test/smart-marker/privacy.html',
    refund: 'https://example.test/smart-marker/refund-policy.html'
  });
});

test('tolerates a trailing slash and surrounding whitespace', () => {
  const expected = {
    terms: 'https://example.test/terms.html',
    privacy: 'https://example.test/privacy.html',
    refund: 'https://example.test/refund-policy.html'
  };

  assert.deepEqual(buildPolicyLinks('https://example.test'), expected);
  assert.deepEqual(buildPolicyLinks('https://example.test/'), expected);
  assert.deepEqual(buildPolicyLinks('https://example.test///'), expected);
  assert.deepEqual(buildPolicyLinks('  https://example.test/  '), expected);
});

test('never produces a double slash after the host', () => {
  for (const base of ['https://example.test/', 'https://example.test', 'https://example.test//']) {
    const links = buildPolicyLinks(base);
    assert.ok(links);
    for (const url of Object.values(links)) {
      assert.equal(url.replace(/^https?:\/\//, '').includes('//'), false, url);
    }
  }
});

test('the exported links stay hidden until a base URL is configured', () => {
  if (POLICY_BASE_URL === '') {
    assert.equal(POLICY_LINKS, null);
    return;
  }

  assert.deepEqual(POLICY_LINKS, buildPolicyLinks(POLICY_BASE_URL));
});
