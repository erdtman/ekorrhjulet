# Training Tracker

Companion PWA to [traningsschema.md](./traningsschema.md), based on [training-app-prd.md](./training-app-prd.md): runs the calisthenics rotation and prescribes **four exercises per day (one per category: Tryck, Bål, Ben, Drag)** that you check off individually, shows a GitHub-style heatmap with streaks and percentages, and shares it all in teams. Swedish + English.

> Note: this deviates from PRD v0.14, which packaged exercises into two passes per day — the model is now four individually checkable exercises per day.

## Stack

- **Client** (`client/`): Vue 3 + TypeScript, Vite, vue-i18n, installable PWA (vite-plugin-pwa) with Web Push.
- **Server** (`server/`): Node.js + TypeScript, Express, SQLite (better-sqlite3) with a typed repository layer, web-push (VAPID), nodemailer.

## Development

```bash
npm install
npm run dev               # server on :3001, client on :5173 (proxied /api)
```

Without `SMTP_URL`, OTP and invite emails are printed to the server console — grab the 6-digit code from there when logging in.

## Tests

```bash
npm test                # everything below except e2e, ~10 s
npm run test:watch      # re-runs what your change affects
npm run test:coverage   # + coverage, with minimum thresholds; HTML in coverage/
npm run test:e2e        # production build in a mobile browser
npm run typecheck       # server, client and the tests themselves
npm run test:all        # all of it, as CI does
```

The first e2e run needs a browser: `npx playwright install chromium`.

| Layer | Where | What is real |
|---|---|---|
| Server unit | `server/src/*.test.ts` | Rotation, stats, dates, auth, reminders, team metrics; in-memory SQLite, frozen clock |
| Server API | `server/src/routes.*.test.ts`, `app.test.ts` | The whole Express app over HTTP, signed in through the real OTP flow |
| Server process | `server/src/process.test.ts` | `index.ts` and the seeder as separate processes with a database on disk |
| Client | `client/src/**/*.test.ts` | Every view and component with the real API module; only `fetch` is faked |
| Contract | `tests/contract/` | The client's `api.ts` against the real server: catches the two drifting apart |
| End-to-end | `tests/e2e/` | Built client and server, separate database per worker, mobile Chromium |

Tests read login codes and invite links from the emails the server prints when SMTP is not configured, so there are no test-only hooks in the app. Environment variables such as `SMTP_*` and `DATA_DIR` are overridden: tests never send mail or touch `server/data`.

**Known bugs** are written as the desired behavior in `server/src/known-bugs.test.ts` and `client/src/known-bugs.test.ts` with `it.fails`. They turn red when the bug is fixed; change them to `it` then.

CI runs everything on pull requests, and again on `main` before deploying.

## Production

```bash
npm run build   # server -> server/dist, client -> client/dist
npm start       # serves the API and the built client on :3001
```

## Deploying

Every push to `main` runs the tests and then [deploys](.github/workflows/deploy.yml) to Inleed over FTP. It deletes each old file before uploading the new one, because the host's FTP server doesn't shorten a file it overwrites, and it touches nothing else there, such as the database. The deploy ends by restarting the app (Passenger watches `tmp/restart.txt` in the app folder) and waiting for `GET /api/health` to report the new release. If that never happens the deploy fails; the reason is then in the app's log in the Inleed control panel.

The check covers that the server starts, not that it can send email. New or updated server dependencies still have to be installed on the host with NPM install in the control panel.

## Environment

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | API/app port |
| `DATA_DIR` | `server/data` | SQLite DB + generated VAPID keys |
| `APP_ORIGIN` | `http://localhost:5173` | Public origin used in emails; https enables Secure cookies |
| `SMTP_HOST` | _(unset)_ | SMTP server; set it to send mail. Unset and no `SMTP_URL` = log emails to stdout |
| `SMTP_PORT` | `465` | `465` implicit TLS, `587` STARTTLS |
| `SMTP_USER` / `SMTP_PASS` | _(unset)_ | SMTP credentials, used verbatim -- no percent-encoding needed |
| `SMTP_SECURE` | `true` on port 465 | Override TLS mode (`true`/`false`) |
| `SMTP_URL` | _(unset)_ | Fallback, only when `SMTP_HOST` is unset: `smtp://user:pass@host:port`, every component percent-encoded (`@` in a username is `%40`) |
| `EMAIL_FROM` | `Training Tracker <no-reply@localhost>` | From header |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | _(auto-generated)_ | Web Push keys |

## Android app

`android/` is a [Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity): a shell with no code of its own that opens the deployed site full-screen in the phone's browser engine. Web deploys reach the app immediately; it only needs a new release when something in `android/` changes. Push reminders and login work as in the installed PWA (a plain WebView has no Web Push).

One-time setup:

1. Check `twaHost` in `android/gradle.properties` (the production host) and `applicationId` in `android/app/build.gradle.kts` (permanent once on Google Play).
2. Run `android/setup-signing.sh`. It creates the release key, stores it as GitHub secrets, and writes `client/public/.well-known/assetlinks.json`. Back up the key and password it prints.
3. Commit `assetlinks.json` and push to `main`. Until the site serves that file, the app works but shows a browser address bar.

The **Android app** workflow then builds a signed APK (to install directly) and AAB (to upload to Google Play) as a run artifact. Without the secrets, and on pull requests, it builds a debug APK, which always shows the address bar.

Google Play re-signs the app with its own key: after the first upload, copy the SHA-256 fingerprint from the app signing page in Play Console and add it to `sha256_cert_fingerprints` next to the existing one.

To build locally (needs the Android SDK): `cd android && ./gradlew assembleDebug`.

## Notes

- The rotation position is **derived** from the append-only activity log — no stored pointer (PRD §8).
- Reminders fire per user-local time, name the exercises still remaining today, and are suppressed once all four are done (PRD §10). Push requires the PWA to be installed on a mobile home screen (iOS 16.4+/Android) with notifications allowed.
