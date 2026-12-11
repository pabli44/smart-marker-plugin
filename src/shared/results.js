/**
 * SmartMarker - Shared result rendering
 * Builds the stacked result cards used by both the popup and the side panel.
 * DOM only: no bookmark fetching and no search logic (see bookmarks.js).
 */

/**
 * A single line of copy shown under the "no bookmarks" empty state heading.
 * @typedef {{ text: string, emphasis?: 'plain' | 'strong' | 'small' }} EmptyStateTip
 */

/**
 * Render a bookmark list into a container as stacked result cards.
 *
 * The card structure and class names are shared by both views on purpose, so each view keeps its
 * own stylesheet while rendering the same markup.
 *
 * @param {Array<{title: string, url: string, folderName: string, folderPath: string}>} bookmarks
 * @param {HTMLElement} container
 * @param {{
 *   hasBookmarks?: boolean,
 *   emptyStateTips?: EmptyStateTip[]
 * }} [options]
 *   hasBookmarks: false when the user has no bookmarks at all, true when a search simply returned
 *   nothing. It selects which of the two empty states is rendered.
 *   emptyStateTips: view-specific copy shown under the "no bookmarks" heading.
 * @returns {void}
 */
export function renderResults(bookmarks, container, options = {}) {
  if (!container) {
    return;
  }

  const { hasBookmarks = true, emptyStateTips = [] } = options;

  container.innerHTML = '';

  if (!bookmarks || bookmarks.length === 0) {
    container.appendChild(createEmptyState(hasBookmarks, emptyStateTips));
    return;
  }

  bookmarks.forEach(bookmark => {
    try {
      container.appendChild(createResultItem(bookmark));
    } catch (error) {
      console.error('Error creating bookmark element:', error);
    }
  });
}

/**
 * Build one result card.
 * @param {{title: string, url: string, folderName: string, folderPath: string}} bookmark
 * @returns {HTMLElement}
 */
function createResultItem(bookmark) {
  const resultItem = document.createElement('div');
  resultItem.className = 'result-item';
  resultItem.onclick = () => {
    chrome.tabs.create({ url: bookmark.url });
  };

  const titleEl = document.createElement('div');
  titleEl.className = 'result-title';
  titleEl.textContent = bookmark.title || 'No title';

  const urlEl = document.createElement('div');
  urlEl.className = 'result-url';
  urlEl.textContent = bookmark.url || 'No URL';

  const folderEl = document.createElement('div');
  folderEl.className = 'result-folder';
  folderEl.textContent = bookmark.folderName || 'No folder';
  folderEl.title = bookmark.folderPath || 'No folder';

  resultItem.appendChild(titleEl);
  resultItem.appendChild(urlEl);
  resultItem.appendChild(folderEl);

  return resultItem;
}

/**
 * Build the empty state block.
 *
 * Two distinct states are kept: the user has no bookmarks at all, or this search returned nothing.
 * @param {boolean} hasBookmarks
 * @param {EmptyStateTip[]} emptyStateTips
 * @returns {HTMLElement}
 */
function createEmptyState(hasBookmarks, emptyStateTips) {
  const emptyState = document.createElement('div');
  emptyState.className = 'no-results';

  const heading = document.createElement('h3');
  heading.textContent = hasBookmarks ? '🔍 No results found' : '📌 No bookmarks found';
  emptyState.appendChild(heading);

  if (hasBookmarks) {
    const hint = document.createElement('p');
    hint.textContent = 'Try a different search term';
    emptyState.appendChild(hint);

    return emptyState;
  }

  emptyStateTips.forEach(tip => {
    const line = document.createElement('p');

    if (tip.emphasis === 'strong' || tip.emphasis === 'small') {
      const emphasized = document.createElement(tip.emphasis);
      emphasized.textContent = tip.text;
      line.appendChild(emphasized);
    } else {
      line.textContent = tip.text;
    }

    emptyState.appendChild(line);
  });

  return emptyState;
}
