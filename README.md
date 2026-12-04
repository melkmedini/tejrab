# Our Kitchen: meals, cooking and grocery planner for two

A small app you install on both phones (Android and iPhone) to plan the week's meals together:

- **Meal plan.** Plan breakfast, lunch and dinner for each day of the week. Set who cooks (you, your partner or both) and at what time, and tick meals off once they're cooked. You can also copy last week's plan.
- **Groceries.** One shared shopping list, sorted by aisle. Tick items as you put them in the cart, and you see each other's changes live.
- **Shopping trips.** Plan when you go shopping, where, and who goes.
- **Baby & Drugstore.** A second list for baby clothes (with sizes, e.g. 62/68), baby care, drugstore items and the Apotheke. Tag items with the shop (dm, Rossmann, Müller, Apotheke) and tap the shop's name when you're in it to see only what to buy there. *Quick add* has common baby items ready to tap.
- **Receipts.** Take a photo of a receipt (or upload a picture, screenshot or small PDF). Photos are shrunk automatically and shared with your partner.
- **Expenses.** Track spending at dm, Rossmann, Müller, the Apotheke and other shops. You get monthly totals for drugstores, Apotheke and other shops, totals per shop, who paid, how much was for the baby, and year-to-date totals. *Export CSV* gives you the year's expenses for your tax return (Steuererklärung).
- **Recipes.** Save family recipes with their ingredients. When you plan a recipe, its ingredients go onto the grocery list in one tap. Or tap **Add week's ingredients** to add a whole week's ingredients at once.
- **Offers near you.** One-tap links to this week's offers at Lidl, Netto, REWE, Konsum, Aldi, dm, Rossmann and Müller, plus a page with all Dresden leaflets. Every link is editable in Settings → *Shops & offer links*.
- **Price memory.** When you edit an item you can note what you paid and where. The list then shows the cheapest shop you've seen for it, e.g. *Netto 0,89 € · Lidl 1,05 €*, with the cheapest in green. After a few shops it knows the real prices of the things you actually buy.
- **Calendar reminders.** The 📆 button adds a cooking slot or shopping trip to the phone's calendar, with a reminder 30 minutes before.
- Works offline, has a dark mode, and has no ads or accounts. Backup export/import is in Settings.

Receipt photos are stored in the Firestore database itself, so you don't need Firebase Storage or a paid plan.

It's a Progressive Web App: plain HTML, CSS and JS with no build step. Each phone installs it from its browser, so no App Store is needed.

---

## 1. Put it online (GitHub Pages, free)

This repository is public, so GitHub Pages can host it:

1. On GitHub, open **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**. Pick the branch that has these files (`main` after you merge) and the folder `/ (root)`, then save.
3. After about a minute the app is at `https://melkmedini.github.io/tejrab/`.

(Netlify, Cloudflare Pages or Vercel also work. The site is just this folder.)

## 2. Turn on sync between the two phones (Firebase, free, about 5 minutes)

Without this step, each phone keeps its own separate data. To share one plan and one list:

1. Go to <https://console.firebase.google.com>, click **Add project**, and give it a name (Google Analytics is not needed).
2. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable.**
3. **Build → Firestore Database → Create database.** Pick a location near you and start in **production mode**.
4. In Firestore, open the **Rules** tab, paste the contents of [`firestore.rules`](firestore.rules), and click **Publish**. (If you set this up before, paste the rules again: receipts need the updated version.)
5. **Project settings (⚙️) → Your apps → Web (`</>`)**: register an app (no hosting needed) and copy the `firebaseConfig = { ... }` block.
6. Paste it into [`config.js`](config.js) as `window.FIREBASE_CONFIG = { ... }`, then commit and push.
   (Or skip editing files: open the app → **Settings → Firebase config (advanced)** and paste it there on each phone.)

Then link the two phones:

- **Phone 1:** Settings → **Create household**. A code like `K7QP-3MZD-W9TX-HF2A` appears.
- **Phone 2:** Settings → **Join with a code** → type that code.

The badge at the top right shows **✅ Synced**. Changes appear on the other phone within a second or two. Changes made offline sync when the phone is back online.

> The household code is the key to your data. Anyone who has the app link **and** the code can see and edit your list, so share it only with your partner. The Firebase config in `config.js` is not a secret.

## Testing and releasing

`node tests/smoke.mjs` runs the whole app in a headless browser and checks the things
that matter: meal planning, recipe ingredients reaching the right aisles, the grocery
and drugstore lists, remembered prices, receipt photos, expense totals, and that
everything survives a restart. It needs Playwright and serves the files from disk, so
no web server is required.

A `/release` skill lives in `.claude/skills/release/`. In a Claude Code session on this
repo, asking to release runs the smoke test, bumps the offline cache, pushes to `main`,
waits for the Android build and hands over the finished APK.

## Why there's no automatic price comparison

There is no official API for Bring!, kaufDA, Lidl, Netto, REWE or Konsum, and browsers block a web app from reading those sites directly (CORS). Live prices would mean a paid scraping service plus a server to run it, which breaks whenever a shop changes its site. The offer links and the price memory give the same answer without any of that.

## Android app (APK)

Every push to `main` builds an Android app on GitHub (see `.github/workflows/android.yml` and `android/`) and publishes it as a release.

- Direct download: <https://github.com/melkmedini/tejrab/releases/latest/download/OurKitchen.apk>
- Open that link on the Android phone, then open the downloaded file. If Android asks, allow **Install unknown apps** for your browser.
- The APK includes the app itself, so it works without hosting. iPhones can't install APKs: for the iPhone, use the web link below.

**Keeping updates installable (optional, one time).** Android only installs a new version over the old one if both were signed with the same key. Make a key once on your computer and store it as a private repository secret:

```sh
keytool -genkeypair -keystore ourkitchen.keystore -storetype PKCS12 -alias ourkitchen \
  -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Our Kitchen"
base64 -w0 ourkitchen.keystore   # on macOS: base64 -i ourkitchen.keystore
```

In GitHub, go to **Settings → Secrets and variables → Actions** and add `ANDROID_KEYSTORE_BASE64` (the base64 text) and `KEYSTORE_PASSWORD` (the password you chose). Keep the keystore file private and never commit it. Until you do this, each build gets a new key, so to update you uninstall the old app first. Before that, export a backup in Settings unless sync is on.

## 3. Install it on each phone

- **iPhone:** open the link in **Safari** → Share button → **Add to Home Screen**.
- **Android:** open the link in **Chrome** → menu ⋮ → **Install app** (or *Add to Home screen*).

Then open the app **from the home-screen icon** and do the household step (Create/Join) there. On iPhone, the home-screen app keeps its data separately from Safari.

Finally, in Settings set your names and choose **"On this phone, I am"** on each phone.

---

## Files

| File | What it is |
| --- | --- |
| `index.html`, `app.css`, `app.js` | The app |
| `config.js` | Your Firebase config (optional) |
| `firestore.rules` | Security rules to paste into Firebase |
| `manifest.webmanifest`, `sw.js`, `icons/` | Installability and offline support |

To try it on a computer, serve the folder with any static server (for example `python3 -m http.server`) and open it in a browser.
