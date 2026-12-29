# Training Tracker

Companion PWA to [traningsschema.md](./traningsschema.md), based on [training-app-prd.md](./training-app-prd.md): runs the calisthenics rotation and prescribes **four exercises per day (one per category: Tryck, Bål, Ben, Drag)** that you check off individually, shows a GitHub-style heatmap with streaks and percentages, and shares it all in teams. Swedish + English.

> Note: this deviates from PRD v0.13, which packaged exercises into two passes per day — the model is now four individually checkable exercises per day.

## Stack

- **Client** (`client/`): Vue 3 + TypeScript, Vite, vue-i18n, installable PWA (vite-plugin-pwa) with Web Push.
- **Server** (`server/`): Node.js + TypeScript, Express, SQLite (better-sqlite3) with a typed repository layer, web-push (VAPID), nodemailer.

## Development

```bash
npm install
npm run icons -w client   # generate PWA icons (once)
npm run dev               # server on :3001, client on :5173 (proxied /api)
```

Without `SMTP_URL`, OTP and invite emails are printed to the server console — grab the 6-digit code from there when logging in.

## Tests

```bash
npm test   # vitest: rotation engine + streak/percentage math
```

## Production

```bash
npm run build   # server -> server/dist, client -> client/dist
npm start       # serves the API and the built client on :3001
```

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

## Notes

- The rotation position is **derived** from the append-only activity log — no stored pointer (PRD §8).
- Reminders fire per user-local time, name the exercises still remaining today, and are suppressed once all four are done (PRD §10). Push requires the PWA to be installed on a mobile home screen (iOS 16.4+/Android) with notifications allowed.
