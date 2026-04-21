# ZIPPit

Mobile-first PWA for water bottle wholesale tracking. Vanilla HTML/CSS/JS + Firebase Realtime Database. Deployable for free on GitHub Pages.

## Free hosting setup (5 minutes)

### 1. Push to GitHub

1. Create a new public GitHub repo (e.g. `zippit`).
2. Copy everything inside this `zippit/` folder into the **root** of that repo.
3. Commit and push.

### 2. Enable GitHub Pages

1. Open the repo on GitHub → **Settings** → **Pages**.
2. Under **Source**, select **Deploy from a branch**.
3. Branch: `main` (or `master`), folder: `/ (root)`. Save.
4. After ~30 seconds your app will be live at:
   `https://<your-username>.github.io/<repo-name>/`

### 3. Firebase Realtime DB rules

Open your Firebase project → **Realtime Database** → **Rules**, paste this and publish:

```json
{
  "rules": {
    ".read": true,
    ".write": true
  }
}
```

> NOTE: This is fine for a small private team. If you ever expose the URL publicly, switch to Firebase Authentication and stricter rules.

### 4. First login

- Default user: **Owner** with PIN `1234`.
- Open the app on each device, log in, and you're synced.
- Add more users (Owner / Partner / Staff) from **More → Users & PINs**.

### 5. Install on Android (Add to Home Screen)

Open the URL in Chrome → tap the **⋮** menu → **Add to Home Screen**. The app behaves like a native app from then on.

## Files

- `index.html` — App shell
- `styles.css` — All CSS, dark/light theme
- `firebase.js` — Firebase init + DB helpers
- `state.js` — Central state
- `ui.js` — Toast, modal, confirm dialog
- `users.js`, `settings.js`, `batches.js`, `clients.js`, `labels.js`, `sales.js`, `payments.js`, `expenses.js`, `profit.js`, `dashboard.js`, `audit.js` — Feature modules
- `app.js` — Entry point that wires everything together
- `manifest.json` — PWA manifest

## Tech

- Vanilla JS (ES modules), no bundler
- Firebase Realtime Database for sync
- Chart.js (CDN) for charts
- Plus Jakarta Sans (Google Fonts)
