// Service worker for SmartMarker Plugin.
// Bookmarks are read on demand by the popup and the side panel through
// src/shared/bookmarks.js, so the service worker keeps no bookmark state.

chrome.runtime.onInstalled.addListener(() => {
  console.log('🎉 SmartMarker Plugin installed successfully');
  console.log('📌 Version: 1.0');
  console.log('🔍 Quick bookmark search');
  console.log('📁 Shows folder for each bookmark');
});

console.log('🚀 SmartMarker service worker started');
