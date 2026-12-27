# Personal Dashboard (PWA)

A clean, modern, installable Progressive Web App (PWA) built with HTML, CSS, and vanilla JavaScript — zero build steps, zero dependencies.

## Features

- **Installable Phone App (PWA)**: Includes `manifest.json`, offline service worker (`sw.js`), crisp app icons (`192x192`, `512x512`, maskable, and iOS `apple-touch-icon`), safe-area insets for notched phones, and an automatic **Install App** button.
- **Offline Ready**: Works without an internet connection after the first visit; tasks and notes save to `localStorage`.
- **Live Progress Indicator**: Animated circular progress ring, linear progress bar, and real-time counters (`Total`, `Completed`, `Remaining`).
- **Working Task List**: Add tasks with category, priority, and due labels; edit inline (edit button or double-click); delete with **Undo** toast recovery; bulk `Complete all` and `Clear done`.
- **Filtering, Sorting & Notes**: Filter by status (`All`, `Active`, `Completed`), click category bars to filter, search by keyword, sort, auto-saved quick notes, and light/dark theme toggle with matching status bar color.

## How to Install on Your Phone (Zero Coding)

1. Upload this folder (or unzip `personal-dashboard-pwa.zip`) to a free HTTPS host — the fastest option is **Netlify Drop** (`https://app.netlify.com/drop`), or **Vercel** / **GitHub Pages**.
2. Open the live `https://...` link on your phone:
   - **Android (Chrome):** Tap **Install App** at the top of the dashboard (or menu `⋮` → **Install app** / **Add to Home screen**).
   - **iPhone / iPad (Safari):** Tap **Install App** for quick steps, or tap **Share** → **Add to Home Screen** → **Add**.

## Files

- `index.html` — Semantic markup and PWA meta tags
- `styles.css` — Responsive design system, safe-area padding, and light/dark themes
- `app.js` — Task logic, progress calculations, filters, persistence, and PWA install/offline setup
- `manifest.json` — App name, display mode, theme colors, and icon definitions
- `sw.js` — Service worker for offline caching
- `icons/` — App icons for Android, iOS, and desktop browsers
