# iPhone and Android apps

Real apps built with [Capacitor](https://capacitorjs.com). Each one opens https://spotonbid.com and adds what a
browser can't do: Face ID or fingerprint lock, a camera button for receipts and job photos, printing, and a page for
when there is no signal.

- **Site changes reach the apps right away.** Merging to `main` is enough. A new app version is only needed when
  something in `ios/`, `android/`, `capacitor.config.json` or a Capacitor package changes.
- **Older app versions stay in use**, so site code must check a feature is there first: `src/lib/nativeApp.ts`.
- App-only code: `src/lib/nativeApp.ts`, `src/lib/appLock.ts`, `src/components/AppLock.tsx`,
  `src/components/TakePhotoButton.tsx`, `src/native-app.css`. All of it is off in a browser.
- The app's id is `com.spotonbid.app`. It can't change once the app is in a store.
- `mobile/web/offline.html` is the "Can't reach SpotOn Bid" page. It ships inside the app.
- After changing any of the native parts, run `npx cap sync` (Node 24).
- No Mac needed: `.github/workflows/phone-apps.yml` builds both apps and opens them on simulated phones.
