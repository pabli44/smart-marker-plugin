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

  const statusEl = ensureStatusElement(container);
  clearRenderedChildren(container, statusEl);

  const resultCount = bookmarks ? bookmarks.length : 0;
  statusEl.textContent = resultCount === 1 ? '1 result' : `${resultCount} results`;

  if (resultCount === 0) {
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
 * Return the visually hidden live region that announces how many results were rendered.
 *
 * The element is created once and kept across renders: a live region that is destroyed and
 * recreated on every search is not reliably announced, while a persistent one is.
 *
 * @param {HTMLElement} container
 * @returns {HTMLElement}
 */
function ensureStatusElement(container) {
  let statusEl = container.querySelector(':scope > .results-status');

  if (!statusEl) {
    statusEl = document.createElement('p');
    statusEl.className = 'results-status';
    statusEl.setAttribute('role', 'status');
    container.prepend(statusEl);
  }

  return statusEl;
}

/**
 * Remove every rendered child of the container except the persistent status element.
 * @param {HTMLElement} container
 * @param {HTMLElement} statusEl
 * @returns {void}
 */
function clearRenderedChildren(container, statusEl) {
  Array.from(container.children).forEach(child => {
    if (child !== statusEl) {
      child.remove();
    }
  });
}

/**
 * Build one result card.
 *
 * The card is a native <button type="button">, so it is focusable with Tab and Enter/Space
 * activate it through the browser's own button behaviour — no key handler is needed and none is
 * added, which is what keeps a keyboard activation from firing twice.
 *
 * The inner parts are <span> elements because a button's content model is phrasing content: a
 * <div> inside a <button> is invalid HTML even though browsers render it. The stylesheets give
 * each span the block-level layout the previous divs had.
 *
 * @param {{title: string, url: string, folderName: string, folderPath: string}} bookmark
 * @returns {HTMLElement}
 */
function createResultItem(bookmark) {
  const resultItem = document.createElement('button');
  resultItem.type = 'button';
  resultItem.className = 'result-item';
  resultItem.addEventListener('click', () => {
    chrome.tabs.create({ url: bookmark.url });
  });

  const titleEl = document.createElement('span');
  titleEl.className = 'result-title';
  titleEl.textContent = bookmark.title || 'No title';

  const urlEl = document.createElement('span');
  urlEl.className = 'result-url';
  urlEl.textContent = bookmark.url || 'No URL';

  const folderEl = document.createElement('span');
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
