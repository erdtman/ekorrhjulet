# Training Tracker — Product Requirements (v0.14)

A companion web app to the calisthenics schedule. Mobile-first, installable to the home screen (PWA). It runs the schedule's rotation, tells you the specific exercises to do next (including in reminders), logs activities, shows a GitHub-style history with streaks and percentages, and shares all of that inside one or more teams — in Swedish or English.

---

## 1. Goals

- One-tap logging, and the app always knows **what to do next** (specific exercises).
- A satisfying visual history (heatmap) plus streaks and percentages that reward doing your two-a-day.
- Reminders that name the exact exercises due.
- Light social accountability through teams.

## 2. Tech stack & architecture

- **Frontend**: Vue 3 + TypeScript, Vite, `vue-i18n`, installable PWA (vite-plugin-pwa / Workbox).
- **Backend**: Node.js + TypeScript API. Required — teams, invites, OTP, rotation state, and push need shared server state.
- **Datastore**: **SQLite** on the server (better-sqlite3 or libSQL) with a typed query layer (Drizzle / Kysely / Prisma). Single-node, simple deploy.
- **Push**: Web Push (VAPID) via the service worker, mobile installed-PWA only (§10).

## 3. Non-functional

- **PWA**: standalone, mobile-first, "Add to Home Screen".
- **Updates**: a new release reaches open and installed copies by itself, without the user closing the app, and never interrupts something being typed.
- **Timezone**: a "day" is bounded by the user's local tz; store UTC + tz; compute days/streaks/reminders in local time.
- **Localization**: full UI translation, Swedish + English (§7).
- **Week**: Monday-start (ISO) weeks for everyone (§7).
- **Privacy**: activity private except to teams the user belongs to.
- **Troubleshooting**: the server logs errors and requests, kept for 14 days. Whoever runs the app can read and follow the log over https with a secret token, also when the app is down. Users appear in it by id only; email addresses, login codes and tokens are masked.

## 4. Core constants & domain model

- **DAILY_TARGET = 2 activities/day** (fixed; drives streaks and percentages).
- **User**: id, email (unique), display_name, timezone, locale, created_at.
- **Session**: id, user_id, device, created_at, last_active_at, idle_expires_at (~1 week after last activity), absolute_expires_at (~1 year after creation). Multiple concurrent sessions per user.
- **Exercise** (built-in catalog, read-only in MVP): id, name, **category**, **pool_order** (rank within its category for rotation), video_url, notes. Global.
- **Category**: Tryck / Bål / Ben / Drag.
- **PassType**: `Tryck/bål` (covers Tryck + Bål) and `Ben/drag` (covers Ben + Drag); they alternate.
- **Rotation position is *derived* from the activity log** (no stored pointer): the last completed exercise per category and the next pass-type are computed by replaying the log. Storing exercise_ids on each activity is what makes this possible — and preserves exercise-level history for later.
- **Activity (Pass)**: id, user_id, performed_on (local date it counts for: the day it was logged, or the day before — §8), performed_at (when it was logged), pass_type, **exercise_ids[]** (the two prescribed exercises completed — one per category of the pass-type), categories[] (derived), note (optional). No reps. **Append-only** (no edit/delete).
- **DayRollup** (derived): user_id + date → activity_count, day_state ∈ {full, half, missed, future}.
- **Reminder**: user_id, slot (1|2), local_time, enabled (set at account creation).
- **PushSubscription**: user_id, endpoint, keys, device, created_at.
- **Team / TeamMembership / TeamInvite**: id, name, roles, status, token, expiry, joined_at.

Streaks/percentages derived per user; team metrics derived from member data.

## 5. Accounts & onboarding (OTP login)

- Passwordless: email → 6-digit code (~10 min, single use) → authenticated. First verification of an unknown email creates the account.
- **Onboarding captures**: display_name, timezone, locale, and the **two daily reminder times**. Editable later.
- Resend after cooldown; rate-limited.
- **Sessions**: multiple devices / concurrent sessions allowed. A session uses a **sliding ~1-week idle timeout** (kept alive by at least weekly use) up to an **absolute ~1-year cap**, after which a new OTP is required. Explicit sign-out ends that device's session. (Exact durations configurable.)

## 6. Exercise catalog (built-in reference)

- Read-only seeded catalog = the schedule's exercises, each with localized name (sv/en), category, **pool order**, and video link.
- The pools (ordered exercises per category) are the input to the rotation engine (§8).
- No user-created exercises, equipment tags, or rep/target tracking in MVP.

## 7. Localization (i18n)

- Ship **Swedish + English**. UI follows the browser locale (Swedish if sv, else English), overridable, stored on the user. **English fallback.** *(L)*
- `Intl` for date/time/number formatting. **Monday-start ISO weeks for everyone**; ISO week numbers optional label. *(M)*
- Only built-in exercises in MVP; names localized sv/en. *(N)*
- OTP/account emails in the recipient's locale; **invite emails in the inviter's locale**, join page auto-detects + switchable. *(O)*

## 8. Rotation engine (in MVP) & logging

- Each category has an **ordered pool** of exercises. The rotation position is **derived from the activity log**, not stored: the last completed exercise per category and the next pass-type (alternating Tryck/bål ↔ Ben/drag) are computed by replaying the log (defaults when there's no history: first pass-type = Tryck/bål, first exercise of each pool).
- **Next activity** = the next pass-type → for each of its two categories, the next exercise after the last completed one (wrapping at the pool's end). The app always knows the specific upcoming exercises.
- **Logging** = check off the **current prescribed activity, now**. Recording its exercise_ids advances the derived rotation. (Choosing/swapping a different exercise is post-MVP.)
- **Forgotten yesterday**: what was missed yesterday (in the user's local time) can still be checked off today. Scroll up from today on the home page to reach yesterday; until scrolled to, it can't be checked off by accident. It logs what was prescribed yesterday, and today's prescription moves on unless it's already done. It counts for yesterday everywhere, so completing yesterday also restores the streak.
- **No back-dating further than yesterday, no editing, no deleting** — the activity log is append-only.

### Definitions

- **Completed day (streak)** = 2 activities done (= DAILY_TARGET).
- **Half day** = 1 activity: half cell, counts toward %, breaks the streak.
- **Missed day** = 0 activities: breaks the streak.

### Rest is not modeled

The app rotates exercises continuously and has **no concept of rest**. A rest day is simply a day without 2 activities — and, like any such day, it breaks the streak. By design: the system only knows exercise activities and whether you did your two.

## 9. Personal activity & stats

- **Heatmap** (GitHub-style): trailing year default, scrollable; tap a cell for that day's activities (with their exercises, and the time or — if logged the day after — "added later"). Cell states: **full** (2), **half** (1), **missed** (0), **future/no-data**.
- **Percentage** (week/month/year + past): `day_credit = min(activities, 2)/2`; `period_% = average(day_credit over days elapsed) × 100`.
- **Streaks**: current; longest all-time / this year / this month. Consecutive days hitting 2 activities; below 2 resets.
- **Category coverage** captured per activity (via the logged exercises), enabling a Tryck-vs-Drag balance view as a fast follow.

## 10. Notifications / reminders

- **Two daily reminder times**, set at account creation, each toggleable, fired in local tz.
- **Each reminder names the next not-done activity's exercises**, derived from the log at send time. Skip the morning one and the evening reminder points at the same activity.
- **Day-level suppression**: a reminder fires only if **fewer than 2 activities** are done today. Once both are done, no more reminders that day — so you may get morning-but-not-evening, or neither if you'd already finished. *(Q)*
- **Web Push** via the service worker, **mobile installed PWA only** (iOS 16.4+ / Android). No desktop. *(R)*
- Requires notification permission; if denied, reminders don't fire.

## 11. Teams

- Create a team (owner), **invite by email**, accept via OTP signup. **Multiple teams**; leave; owner removes members.
- Members see each other's heatmaps and stats.
- **Team views**: stream (feed + milestones + joins; the 10 latest entries only); team heatmap (intensity = share of active members with a completed day); streak leaderboard (1st, 2nd, … up to a **full-team streak**); team percentage (day_credit averaged across members and their membership days).
- **Full-team streak** = consecutive days where every active member completed 2 activities; any miss breaks it. *(Threshold option later — §12-E.)*
- **Membership math (F)**: per-user is source of truth; team derived; counts from join date forward; leavers drop from active denominators, past stays in history.
- **Scope (G)**: activity is **global** across all the user's teams.

## 12. Decisions & remaining questions

**Resolved:** A (activity-only logic), B (target 2), F, G (global), L, M, N, O, Q, R, plus half-day/percentage rules, **category recovered per activity**, and **rest not modeled at all** (a rest day reads as a non-completed day and breaks the streak — by design). **Rotation engine in MVP**, with its position **derived from the append-only activity log** (no stored pointer). **Logging is append-only**: check off the current activity, or one forgotten yesterday — no back-dating further than that, editing, or deleting. **Reminders** name the next not-done activity and are suppressed once both activities are done that day. **No offline support in MVP** — the app requires a connection.

**No open MVP questions.**

**Parked (non-MVP):** deviating/swapping prescribed exercises; full-team streak threshold (E); reps/sets/load; equipment; user-created exercises; data export.

## 13. Out of scope (MVP) / later

User-created/edited exercises; equipment; rep/set/target/load tracking; exercise swapping/deviation; data export; stream comments/reactions; public profiles; native apps; desktop/email reminders; more than two reminder slots; any notion of rest days or recovery scheduling; back-dating further than yesterday; editing or deleting activities; offline support / local sync (the app requires a connection in MVP).

## 14. Suggested MVP cut

Auth + onboarding (locale, tz, two reminder times) → built-in catalog with pools/videos → rotation engine (knows next exercises) → log the prescribed activity → heatmap + percentage + streaks → two mobile web-push reminders naming the due exercises (suppress when done) → create/join team by email → team heatmap + stream + streak leaderboard + team %.
