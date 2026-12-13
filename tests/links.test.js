// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCheckoutLink,
  buildPolicyLinks,
  CHECKOUT_LINK,
  CHECKOUT_URL,
  POLICY_BASE_URL,
  POLICY_LINKS
} from '../src/shared/links.js';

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

test('the exported policy links stay hidden until a base URL is configured', () => {
  if (POLICY_BASE_URL === '') {
    assert.equal(POLICY_LINKS, null);
    return;
  }

  assert.deepEqual(POLICY_LINKS, buildPolicyLinks(POLICY_BASE_URL));
});

test('returns null when there is no checkout URL', () => {
  assert.equal(buildCheckoutLink(''), null);
  assert.equal(buildCheckoutLink('   '), null);
  assert.equal(buildCheckoutLink(null), null);
  assert.equal(buildCheckoutLink(undefined), null);
});

test('accepts an absolute https checkout URL and trims it', () => {
  assert.equal(buildCheckoutLink('https://checkout.example.test/buy/abc'), 'https://checkout.example.test/buy/abc');
  assert.equal(buildCheckoutLink('  https://checkout.example.test/buy/abc  '), 'https://checkout.example.test/buy/abc');
  assert.equal(buildCheckoutLink('http://checkout.example.test/buy/abc'), 'http://checkout.example.test/buy/abc');
});

test('rejects anything that is not an absolute http(s) URL', () => {
  for (const candidate of [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'checkout.example.test/buy/abc',
    '/buy/abc',
    'not a url'
  ]) {
    assert.equal(buildCheckoutLink(candidate), null, candidate);
  }
});

test('the exported checkout link stays hidden until a checkout URL is configured', () => {
  if (CHECKOUT_URL === '') {
    assert.equal(CHECKOUT_LINK, null);
    return;
  }

  assert.equal(CHECKOUT_LINK, buildCheckoutLink(CHECKOUT_URL));
});
