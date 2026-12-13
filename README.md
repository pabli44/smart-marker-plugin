# 🚀 SmartMarker Plugin

**A fast, organized bookmark manager for Chromium-based browsers.**

> **Note:** Current version targets Chrome / Edge / Opera / Brave via Manifest V3. Firefox support is planned but not yet implemented.

## ✨ Features

- ✅ **Fuzzy search** powered by [Fuse.js](https://www.fusejs.io/) — find bookmarks by title, URL or folder path
- ✅ **Visual organization** — shows the folder where each bookmark is stored
- ✅ **Two views** — compact popup and persistent side panel
- ✅ **Real-time filtering** — results update as you type
- ✅ **Offline-friendly** — all dependencies are bundled locally

## 💎 Free vs Pro

SmartMarker is free, and everything it does today stays free:

- Fuzzy search over your bookmarks
- Folder labels that show where each bookmark is stored
- The popup and the side panel

**Pro adds exactly one feature: the dead-link scanner.**

- **Price:** US$6, one-time payment
- **Licence:** lifetime — it does not expire
- **No subscription, no recurring charge**

The licence is a key signed with Ed25519 and verified locally inside your browser. There is no
account, no login and no server: the extension never asks anyone whether your key is valid. If you
never buy Pro, the extension is fully functional.

### What the scanner does

When you start a scan, the extension asks Chrome for temporary access to the sites in your bookmarks,
checks each link from your own browser, and revokes that access when the scan ends. The results are
sorted into three groups: links that answer normally, links the server reports as gone, and links
that could not be verified.

It never deletes anything automatically. Every deletion is proposed and needs your explicit
confirmation, and only links the server reports as gone (HTTP 404 or 410) can be deleted. A scan can
still be wrong, so review the list before you confirm.

### How to buy and activate Pro

1. Buy the licence at `[CHECKOUT_URL]`.
2. You receive the licence key by email.
3. Open the SmartMarker side panel, paste the key into the **License key** field and press
   **Activate**.

Policies: [TERMS_URL] · [PRIVACY_URL] · [REFUND_URL]

### Who sells

**Pablo Velilla**, an individual developer resident in Colombia — pablivg@gmail.com. The payment is
processed by `[PAYMENT PROVIDER]`.

## 📋 Why SmartMarker?

Modern browsers save hundreds of bookmarks, but finding them is a pain:

- ❌ Built-in search is limited to exact matches
- ❌ Bookmarks get lost in endless folders
- ❌ No quick way to see where each link is saved

**SmartMarker solves this** with a clean interface and fuzzy search.

## 🎯 How it works

1. Click the SmartMarker icon in your toolbar (popup) or open the side panel.
2. Type a few characters of the title, URL or folder name.
3. Click any result to open it in a new tab.

## 💙 Support & Donations

SmartMarker is free, but you can support its development:

[![Donate with PayPal](https://www.paypalobjects.com/en_US/i/btn/btn_donateCC_LG.gif)](https://www.paypal.com/donate/?hosted_button_id=SPMZP3BUPVMMA)

*Thank you for your support!* 🙏

A donation is not a purchase. It supports development and buys you nothing: it does not unlock the
dead-link scanner. Pro is a separate purchase of a licence — see [Free vs Pro](#-free-vs-pro).

## 📥 Installation

### From Chrome Web Store (Coming Soon)

### Local Development

1. **Clone the repository:**
   ```bash
   git clone https://github.com/pabli44/smart-marker-plugin.git
   cd smart-marker-plugin
   ```

2. **Load the extension in Chrome / Edge / Opera / Brave:**
   - Go to `chrome://extensions` (or `edge://extensions`, etc.)
   - Enable **Developer mode**
   - Click **Load unpacked**
   - Select the `smart-marker-plugin` project folder

3. **Done!** Use the extension from the toolbar or open the side panel.

## 🛠 Technologies Used

- **JavaScript ES modules** — popup, sidepanel and shared logic
- **HTML5/CSS3** — user interface
- **Chrome Extensions Manifest V3** — bookmarks and sidePanel APIs
- **Fuse.js** — fuzzy search (bundled locally)
- **Font Awesome** — icons (bundled locally)

## 📁 Project Structure

```
smart-marker-plugin/
├── manifest.json                    # Extension manifest (MV3)
├── README.md                        # This file
├── donate.html                      # Donation page
├── package.json                     # Test runner only (node --test); no runtime dependencies
├── docs/                            # Policy drafts: terms, privacy, refund
├── odd/                             # Feature documents (tasks, decisions, progress)
├── tools/
│   └── issue-license.mjs            # Mints signed licence keys (needs a private key, never in this repo)
├── tests/                           # node --test suites
├── src/
│   ├── background/
│   │   └── service-worker.js        # Background service worker (install logging)
│   ├── popup/
│   │   ├── popup.html               # Toolbar popup UI
│   │   ├── popup.css                # Popup styles
│   │   └── popup.js                 # Popup logic (ES module)
│   ├── shared/
│   │   ├── bookmarks.js             # Shared bookmark loading & search logic
│   │   ├── results.js               # Shared result renderer (popup + side panel)
│   │   ├── scanner.js               # Dead-link scan engine (classification only)
│   │   ├── scan-permissions.js      # Requests host access for a scan, revokes it afterwards
│   │   ├── license.js               # Signed licence key verification (pure logic)
│   │   ├── links.js                 # Builds the policy links and the checkout link
│   │   └── pro.js                   # Pro gate: the single isPro() interface
│   ├── sidepanel/
│   │   ├── sidepanel.html           # Side panel UI
│   │   ├── sidepanel.css            # Side panel styles
│   │   └── sidepanel.js             # Side panel logic (ES module)
│   └── vendor/
│       ├── fuse.min.js              # Fuse.js (local copy)
│       └── fontawesome/             # Font Awesome CSS & webfonts (local copy)
└── src/icons/                       # Extension icons
```

## 🔒 Permissions

The extension requests the minimum permissions needed:

- `bookmarks` — read your bookmark tree
- `storage` — stores the Pro licence key and a clock-tamper guard, in `chrome.storage.local` only
  (never in `chrome.storage.sync`)
- `sidePanel` — enable the side panel view

Host access is **optional**. It is declared under `optional_host_permissions` and it is not held at
install time: the extension holds no permission to reach any site until you start a dead-link scan.
At that moment it asks Chrome for temporary access to the sites in your bookmarks, checks the links,
and revokes the access when the scan ends — including when the scan fails.

No data is sent to the seller, and the extension talks to no server of its own. The bundled Fuse.js and
Font Awesome files are loaded locally, so the extension works offline and respects the strict Content
Security Policy. The only network requests it ever makes are the dead-link scan checks, which go
directly from your browser to the sites you already bookmarked, and only after you start a scan.

## 🎨 Design

- **Color palette:** Professional blue (#3498db, #2c3e50)
- **Typography:** System fonts (Segoe UI, Roboto, etc.)
- **Animations:** Smooth hover effects and transitions
- **Responsive:** Adapts to popup and side panel sizes

## 🔧 Customization

You can customize:

- **Colors:** modify CSS in `popup.css` / `sidepanel.css`
- **Popup width:** adjust `body { width: ... }` in `popup.css`
- **Search behavior:** edit the Fuse.js options in `src/shared/bookmarks.js`

## 🤝 Contributing

Contributions are welcome!

1. Fork the repository
2. Create a branch for your feature (`git checkout -b feature/new-feature`)
3. Commit your changes (`git commit -m 'feat: add new feature'`)
4. Push to the branch (`git push origin feature/new-feature`)
5. Open a Pull Request

## 📄 License

The source code in this repository is licensed under the **MIT License** — see [LICENSE](LICENSE).
Feel free to use, modify, and distribute it.

The MIT licence covers the source code only. Unlocking the dead-link scanner is a separate purchase
under the [TERMS_URL], and it is what funds the maintenance of the extension.

## 📞 Support

- **GitHub Issues:** [Report an issue](https://github.com/pabli44/smart-marker-plugin/issues)
- **Email:** pablivg@gmail.com

## 🌟 Future Improvements

- [ ] Dark mode
- [ ] Bookmark import/export
- [ ] Custom keyboard shortcuts
- [ ] Firefox support
- [ ] Optional cloud sync

---

**💡 Tip:** Organize your bookmarks in folders for the best SmartMarker experience.

*Made with ❤️ by developers for developers*
