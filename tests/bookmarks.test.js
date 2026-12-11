import test from 'node:test';
import assert from 'node:assert/strict';

import { flattenBookmarks } from '../src/shared/bookmarks.js';

/**
 * Builds a Chrome-shaped bookmark tree:
 *   Bookmarks bar
 *     |- <bookmark>
 *     |- Dev
 *          |- <bookmark>
 */
function tree() {
  return [
    {
      id: '0',
      title: '',
      children: [
        {
          id: '1',
          title: 'Bookmarks bar',
          children: [
            { id: '10', title: 'Example', url: 'https://example.com' },
            {
              id: '2',
              title: 'Dev',
              children: [
                { id: '20', title: 'MDN', url: 'https://developer.mozilla.org' }
              ]
            }
          ]
        }
      ]
    }
  ];
}

function byId(bookmarks, id) {
  const found = bookmarks.find(bookmark => bookmark.id === id);
  assert.ok(found, `expected a bookmark with id ${id}`);
  return found;
}

test('bookmark directly inside "Bookmarks bar" reports its containing folder', () => {
  const bookmarks = flattenBookmarks(tree());
  const example = byId(bookmarks, '10');

  assert.equal(example.folderPath, 'Bookmarks bar');
  assert.equal(example.folderName, 'Bookmarks bar');
  assert.equal(example.title, 'Example');
});

test('nested bookmark reports the full parent path and the last parent segment', () => {
  const bookmarks = flattenBookmarks(tree());
  const mdn = byId(bookmarks, '20');

  assert.equal(mdn.folderPath, 'Bookmarks bar/Dev');
  assert.equal(mdn.folderName, 'Dev');
});

test('bookmark without any parent folder path reports an empty path and "No folder"', () => {
  const bookmarks = flattenBookmarks([
    { id: '30', title: 'Loose', url: 'https://loose.example' }
  ]);

  assert.equal(bookmarks.length, 1);
  assert.equal(bookmarks[0].folderPath, '');
  assert.equal(bookmarks[0].folderName, 'No folder');
});

test('folder path never contains the bookmark own title', () => {
  const bookmarks = flattenBookmarks(tree());

  for (const bookmark of bookmarks) {
    assert.ok(
      !bookmark.folderPath.split('/').includes(bookmark.title),
      `folderPath "${bookmark.folderPath}" must not include the bookmark title "${bookmark.title}"`
    );
  }
});

test('folderName differs from title when the bookmark title is not its folder name', () => {
  const bookmarks = flattenBookmarks(tree());
  const mdn = byId(bookmarks, '20');

  assert.notEqual(mdn.title, 'Dev');
  assert.notEqual(mdn.folderName, mdn.title);
});

test('folder with an empty title between two folders produces no empty segment', () => {
  const bookmarks = flattenBookmarks([
    {
      id: '1',
      title: 'Bookmarks bar',
      children: [
        {
          id: '2',
          title: '',
          children: [
            {
              id: '3',
              title: 'Dev',
              children: [
                { id: '40', title: 'MDN', url: 'https://developer.mozilla.org' }
              ]
            }
          ]
        }
      ]
    }
  ]);

  const mdn = byId(bookmarks, '40');

  assert.equal(mdn.folderPath, 'Bookmarks bar/Dev');
  assert.ok(!mdn.folderPath.includes('//'));
});

test('folder with a missing title produces no empty segment and no leading slash', () => {
  const bookmarks = flattenBookmarks([
    {
      id: '0',
      children: [
        {
          id: '1',
          title: 'Bookmarks bar',
          children: [
            { id: '50', title: 'Example', url: 'https://example.com' }
          ]
        }
      ]
    }
  ]);

  const example = byId(bookmarks, '50');

  assert.equal(example.folderPath, 'Bookmarks bar');
  assert.ok(!example.folderPath.startsWith('/'));
  assert.equal(example.folderName, 'Bookmarks bar');
});

test('folder nodes are never emitted as bookmarks', () => {
  const bookmarks = flattenBookmarks(tree());

  assert.deepEqual(
    bookmarks.map(bookmark => bookmark.id).sort(),
    ['10', '20']
  );
  assert.ok(bookmarks.every(bookmark => typeof bookmark.url === 'string' && bookmark.url.length > 0));
});

test('title fallback and id/url fields are preserved', () => {
  const bookmarks = flattenBookmarks([
    {
      id: '1',
      title: 'Bookmarks bar',
      children: [{ id: '60', title: '', url: 'https://untitled.example' }]
    }
  ]);

  const untitled = byId(bookmarks, '60');

  assert.equal(untitled.title, 'No title');
  assert.equal(untitled.id, '60');
  assert.equal(untitled.url, 'https://untitled.example');
  assert.equal(untitled.folderPath, 'Bookmarks bar');
});

test('empty tree returns an empty array', () => {
  assert.deepEqual(flattenBookmarks([]), []);
});
