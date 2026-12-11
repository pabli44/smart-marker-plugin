// @ts-check

// SmartMarker Side Panel Logic
import { fetchBookmarks, createSearchIndex, searchBookmarks } from '../shared/bookmarks.js';
import { renderResults } from '../shared/results.js';

console.log('Side panel loaded');

// Copy shown under the "no bookmarks" empty state heading.
const EMPTY_STATE_TIPS = [
  { text: '💡 Tip: Save bookmarks in Chrome to use with SmartMarker.', emphasis: 'strong' },
  { text: 'You can organize your bookmarks in folders for better management', emphasis: 'small' }
];

document.addEventListener('DOMContentLoaded', async () => {
  const searchInput = document.getElementById('sidepanelSearchInput');
  const searchBtn = document.getElementById('sidepanelSearchBtn');
  const resultsContainer = document.getElementById('sidepanelResults');

  let bookmarks = [];
  let fuseIndex = null;

  try {
    console.log('Loading bookmarks in side panel...');
    bookmarks = await fetchBookmarks();
    console.log('Bookmarks loaded:', bookmarks.length);

    fuseIndex = createSearchIndex(bookmarks);
    renderResults(bookmarks, resultsContainer, {
      hasBookmarks: bookmarks.length > 0,
      emptyStateTips: EMPTY_STATE_TIPS
    });
    console.log('Results displayed');
  } catch (error) {
    console.error('Error loading bookmarks:', error);
    if (resultsContainer) {
      resultsContainer.innerHTML = '<div class="error">Error: ' + (error.message || String(error)) + '</div>';
    }
  }

  const handleSearch = () => {
    const query = searchInput ? searchInput.value : '';
    const results = fuseIndex
      ? searchBookmarks(fuseIndex, query)
      : [];
    renderResults(results, resultsContainer, {
      hasBookmarks: bookmarks.length > 0,
      emptyStateTips: EMPTY_STATE_TIPS
    });
  };

  if (searchBtn) {
    searchBtn.addEventListener('click', handleSearch);
  }

  if (searchInput) {
    searchInput.addEventListener('input', handleSearch);
  }
});
