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

## Sending a new version

- **iPhone:** run the "Phone apps" workflow by hand with `send_to` set to `testflight`. It needs the repository secrets
  `APPLE_KEY_ID`, `APPLE_ISSUER_ID` and `APPLE_API_KEY` (an Admin team key from App Store Connect). Apple keeps the
  signing certificate, so there is none to renew here.
- **Android:** the same workflow leaves `SpotOnBid-unsigned.aab` in its `android-app` download. Sign it with the upload
  key (never in this repository) and add it to a release in Play Console.
- The build number is the workflow's run number, so each new one is higher than the last.

## Phone alerts

Triggers in `20270102060000_phone_alerts.sql` queue an alert, and the `send-alerts` function hands it to Apple or Google.
The database makes its own password for calling the function. Alerts stay off in an app until its name in
`capacitor.config.json` says `SpotOnBidApp/2`, which is set for the iPhone only. Before changing that for Android:

1. Apply the migration and deploy `send-alerts` with JWT checking off.
2. Set the function's secrets: `APNS_KEY` and `APNS_KEY_ID` (Apple developer account), and `FCM_SERVICE_ACCOUNT` (the
   service account JSON from Firebase).
3. Save the function's address in the Supabase vault as `alerts_url`.
4. Add Firebase's `google-services.json` to `android/app/`. Without it, signing up for alerts closes the Android app.
5. Turn on Push Notifications for `com.spotonbid.app` in the Apple developer account.

`supabase/tests/phone_alerts.sql` checks who gets which alert on a scratch database.

## Features that live in the apps

- **No signal:** the site keeps a copy of active jobs, dates and contacts on the phone. `web/offline.html` shows it, behind Face ID
  when that is on. Signing out removes it.
- **Sharing:** the iPhone's Share button is its own small program, `ios/App/ShareExtension`. It and the app pass files through the app
  group `group.com.spotonbid.app`. On Android `SharedFilesPlugin.java` takes the files itself. The site asks before adding them to Receipts.
- **Icon shortcuts:** listed in `ios/App/App/Info.plist` and `android/app/src/main/res/xml/shortcuts.xml`.

`tests/` tries all three on simulated phones as part of the "Phone apps" workflow.
