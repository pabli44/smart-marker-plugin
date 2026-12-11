/**
 * SmartMarker - Shared bookmark utilities
 * Pure functions without DOM dependencies.
 */

/**
 * Fetch all bookmarks from Chrome and flatten them.
 * @returns {Promise<Array<{
 *   id: string,
 *   title: string,
 *   url: string,
 *   folderPath: string,
 *   folderName: string
 * }>>}
 */
export async function fetchBookmarks() {
  return new Promise((resolve, reject) => {
    chrome.bookmarks.getTree((bookmarksTree) => {
      if (chrome.runtime.lastError) {
        reject(new Error('Could not access bookmarks: ' + chrome.runtime.lastError.message));
        return;
      }

      if (!bookmarksTree || bookmarksTree.length === 0) {
        resolve([]);
        return;
      }

      resolve(flattenBookmarks(bookmarksTree));
    });
  });
}

/**
 * Flatten the Chrome bookmark tree into a plain array.
 * @param {Array<chrome.bookmarks.BookmarkTreeNode>} bookmarksTree
 * @returns {Array<{id: string, title: string, url: string, folderPath: string, folderName: string}>}
 */
export function flattenBookmarks(bookmarksTree) {
  const bookmarks = [];

  function traverse(node, path = '') {
    if (node.url) {
      const folderPath = path;
      const folderName = folderPath.split('/').pop() || 'No folder';

      bookmarks.push({
        id: node.id,
        title: node.title || 'No title',
        url: node.url,
        folderPath,
        folderName
      });
    }

    if (node.children) {
      // Only folders contribute a path segment; untitled folders contribute none.
      const isFolder = !node.url && typeof node.title === 'string';
      const segment = isFolder ? node.title : '';
      const currentPath = segment ? (path ? `${path}/${segment}` : segment) : path;

      node.children.forEach(child => traverse(child, currentPath));
    }
  }

  bookmarksTree.forEach(node => traverse(node, ''));
  return bookmarks;
}

/**
 * Source collections, keyed by the Fuse instance built from them.
 *
 * Fuse 7.0.0 exposes no public way to read back the collection it was built from, so the source
 * array is kept here instead of reaching into Fuse internals.
 * @type {WeakMap<Fuse, Array<Object>>}
 */
const indexedCollections = new WeakMap();

/**
 * Fields a single-character query is matched against.
 */
const SEARCHED_FIELDS = ['title', 'url', 'folderPath'];

/**
 * Create a Fuse.js search index from a flat bookmark list.
 * @param {Array<{id: string, title: string, url: string, folderPath: string}>} bookmarks
 * @returns {Fuse}
 */
export function createSearchIndex(bookmarks) {
  // Fuse.js is loaded as a global script before the module.
  const Fuse = window.Fuse;

  if (!Fuse) {
    throw new Error('Fuse.js is not loaded. Make sure ../vendor/fuse.min.js is included before this module.');
  }

  const fuse = new Fuse(bookmarks, {
    keys: SEARCHED_FIELDS,
    threshold: 0.25,
    includeScore: true,
    ignoreLocation: false,
    // Single-character queries never reach Fuse (see searchBookmarks), so this stays at 2 and
    // two-or-more-character matching keeps its current strictness.
    minMatchCharLength: 2,
    distance: 100
  });

  // Snapshot of the collection, in the order it was passed in.
  indexedCollections.set(fuse, Array.isArray(bookmarks) ? [...bookmarks] : []);

  return fuse;
}

/**
 * Search bookmarks using a Fuse instance created by createSearchIndex().
 *
 * - Empty or whitespace-only query: the full original collection, in its original order.
 * - Single-character query: every bookmark whose title, url or folderPath contains that character,
 *   case-insensitively. Fuse is bypassed here on purpose: with `ignoreLocation: false` and
 *   `threshold: 0.25` it drops matches that sit far from the start of a field, so it cannot
 *   guarantee that every containing bookmark is returned.
 * - Two or more characters: unchanged Fuse fuzzy search.
 *
 * @param {Fuse} fuse
 * @param {string} query
 * @returns {Array<Object>}
 */
export function searchBookmarks(fuse, query) {
  const normalizedQuery = (query || '').trim();
  const collection = indexedCollections.get(fuse);

  if (!collection) {
    throw new Error('Unknown search index. Build it with createSearchIndex() before searching.');
  }

  if (!normalizedQuery) {
    return [...collection];
  }

  if (normalizedQuery.length === 1) {
    const needle = normalizedQuery.toLowerCase();

    return collection.filter(bookmark =>
      SEARCHED_FIELDS.some(field =>
        String(bookmark[field] ?? '').toLowerCase().includes(needle)
      )
    );
  }

  return fuse.search(normalizedQuery).map(result => result.item);
}
