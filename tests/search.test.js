import test from 'node:test';
import assert from 'node:assert/strict';

import { createSearchIndex, searchBookmarks } from '../src/shared/bookmarks.js';
import { loadVendoredFuse, installWindowFuse, installWindowWithoutFuse } from './support/load-fuse.js';

const Fuse = loadVendoredFuse();

/**
 * Deliberately not sorted by id or title: the empty query must preserve this exact order.
 * Every entry carries `title`, `url`, `folderPath` and `folderName`.
 */
const bookmarks = [
  {
    id: '10',
    title: 'Example',
    url: 'https://example.com',
    folderPath: 'Bookmarks bar',
    folderName: 'Bookmarks bar'
  },
  {
    id: '20',
    title: 'MDN',
    url: 'https://developer.mozilla.org',
    folderPath: 'Bookmarks bar/Dev',
    folderName: 'Dev'
  },
  {
    id: '30',
    title: 'Zebra docs',
    url: 'https://zebra.example',
    folderPath: 'Work/Animals',
    folderName: 'Animals'
  },
  {
    id: '40',
    title: 'A very long bookmark title with a z near the end',
    url: 'https://long.example',
    folderPath: 'Reading',
    folderName: 'Reading'
  },
  {
    id: '50',
    title: 'Plain',
    url: 'https://plain.example',
    folderPath: 'Zoo',
    folderName: 'Zoo'
  }
];

function withIndex() {
  installWindowFuse(Fuse);
  return createSearchIndex(bookmarks);
}

function ids(results) {
  return results.map(bookmark => bookmark.id);
}

/**
 * Reference implementation of the single-character contract: a case-insensitive substring match
 * over `title`, `url` and `folderPath`, in the original collection order.
 */
function expectedForCharacter(character) {
  const needle = character.toLowerCase();

  return bookmarks.filter(bookmark =>
    [bookmark.title, bookmark.url, bookmark.folderPath]
      .some(field => String(field).toLowerCase().includes(needle))
  );
}

test('the search index is built with the real vendored Fuse 7.0.0, not a stub', () => {
  assert.equal(Fuse.version, '7.0.0');

  const fuse = withIndex();

  assert.equal(typeof fuse.search, 'function');
  // Documents defect 2: Fuse 7.0.0 exposes no `getCollection()`.
  assert.equal(typeof fuse.getCollection, 'undefined');
});

test('empty query returns every bookmark in the original order', () => {
  const fuse = withIndex();

  const results = searchBookmarks(fuse, '');

  assert.deepEqual(ids(results), ['10', '20', '30', '40', '50']);
  assert.deepEqual(results, bookmarks);
});

test('whitespace-only query behaves like an empty query', () => {
  const fuse = withIndex();

  assert.deepEqual(searchBookmarks(fuse, '   '), bookmarks);
  assert.deepEqual(searchBookmarks(fuse, '\t\n '), bookmarks);
});

test('undefined and null queries behave like an empty query', () => {
  const fuse = withIndex();

  assert.deepEqual(searchBookmarks(fuse, undefined), bookmarks);
  assert.deepEqual(searchBookmarks(fuse, null), bookmarks);
});

test('empty query on an empty collection returns an empty array', () => {
  installWindowFuse(Fuse);
  const fuse = createSearchIndex([]);

  assert.deepEqual(searchBookmarks(fuse, ''), []);
});

test('single-character query returns every bookmark containing that character', () => {
  const fuse = withIndex();

  const results = searchBookmarks(fuse, 'z');
  const expected = expectedForCharacter('z');

  assert.ok(Array.isArray(results));
  assert.ok(results.length > 0, 'a single-character query must not return an empty array');
  assert.deepEqual(ids(results), ['20', '30', '40', '50']);
  assert.deepEqual(ids(results), ids(expected));
  assert.ok(!ids(results).includes('10'), '"Example" contains no "z"');
});

test('single-character query is case-insensitive', () => {
  const fuse = withIndex();

  assert.deepEqual(ids(searchBookmarks(fuse, 'Z')), ids(searchBookmarks(fuse, 'z')));
});

test('single-character query searches the url field', () => {
  const fuse = withIndex();
  const bookmark = bookmarks[0];

  // "c" occurs in the url of bookmark 10 but in neither its title nor its folderPath.
  assert.ok(bookmark.url.toLowerCase().includes('c'));
  assert.ok(!bookmark.title.toLowerCase().includes('c'));
  assert.ok(!bookmark.folderPath.toLowerCase().includes('c'));

  const results = searchBookmarks(fuse, 'c');

  assert.deepEqual(ids(results), ids(expectedForCharacter('c')));
  assert.ok(ids(results).includes(bookmark.id));
});

test('single-character query searches the folder path field', () => {
  const fuse = withIndex();
  const bookmark = bookmarks[4];

  // "z" occurs in the folderPath of bookmark 50 but in neither its title nor its url.
  assert.ok(bookmark.folderPath.toLowerCase().includes('z'));
  assert.ok(!bookmark.title.toLowerCase().includes('z'));
  assert.ok(!bookmark.url.toLowerCase().includes('z'));

  const results = searchBookmarks(fuse, 'z');

  assert.deepEqual(ids(results), ids(expectedForCharacter('z')));
  assert.ok(ids(results).includes(bookmark.id));
});

test('single-character query searches the title field', () => {
  const fuse = withIndex();
  const bookmark = bookmarks[3];

  // "y" occurs only in the title of bookmark 40.
  assert.ok(bookmark.title.toLowerCase().includes('y'));
  assert.ok(!bookmark.url.toLowerCase().includes('y'));
  assert.ok(!bookmark.folderPath.toLowerCase().includes('y'));

  const results = searchBookmarks(fuse, 'y');

  assert.deepEqual(ids(results), ids(expectedForCharacter('y')));
  assert.deepEqual(ids(results), ['40']);
});

test('single-character query matches deep inside a long title', () => {
  const fuse = withIndex();

  // "z" sits at index 37 of the title of bookmark 40; a location-sensitive fuzzy match misses it.
  assert.ok(ids(searchBookmarks(fuse, 'z')).includes('40'));
});

test('single-character query that matches nothing returns an empty array', () => {
  const fuse = withIndex();

  assert.deepEqual(searchBookmarks(fuse, 'q'), []);
});

test('multi-character query still returns results (regression guard)', () => {
  const fuse = withIndex();

  const results = searchBookmarks(fuse, 'example');

  assert.ok(results.length > 0);
  // Pinned against the Fuse options that shipped before this fix.
  assert.deepEqual(ids(results), ['10', '40', '30', '50']);
});

test('multi-character queries keep their exact matches', () => {
  const fuse = withIndex();

  assert.deepEqual(ids(searchBookmarks(fuse, 'MDN')), ['20']);
  assert.deepEqual(ids(searchBookmarks(fuse, 'mozilla')), ['20']);
  assert.deepEqual(ids(searchBookmarks(fuse, 'zoo')), ['50']);
});

test('multi-character query that matches nothing returns an empty array', () => {
  const fuse = withIndex();

  assert.deepEqual(searchBookmarks(fuse, 'qqqq'), []);
});

test('createSearchIndex throws when Fuse is not available', () => {
  installWindowWithoutFuse();

  assert.throws(
    () => createSearchIndex(bookmarks),
    /Fuse\.js is not loaded/
  );

  installWindowFuse(Fuse);
});
