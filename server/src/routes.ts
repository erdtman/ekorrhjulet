import { randomBytes } from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  clearSessionCookie,
  normalizeEmail,
  requestOtp,
  requireAuth,
  sessionCookie,
  verifyOtp,
} from './auth.js';
import { CATALOG, CATALOG_BY_ID, pool } from './catalog.js';
import { config } from './config.js';
import { sendInviteEmail } from './mailer.js';
import { vapidPublicKey } from './push.js';
import type { Repo } from './repo.js';
import { exerciseAfter, todayPlan, type TodayItem } from './rotation.js';
import { computeStats } from './stats.js';
import { fullTeamStreak, teamHeatmap, teamLeaderboard, teamPercentage, teamStream } from './teamstats.js';
import { addDays, isValidTimezone, localDate, startOfIsoWeek, startOfMonth } from './time.js';
import { CATEGORIES, DAILY_TARGET } from './types.js';
import type { Category, User } from './types.js';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Required around every async handler. Express 4 ignores the promise a handler
 * returns, so a rejection (say, a mail server refusing an address) would be
 * unhandled and end the process. This passes it to the error handler instead.
 */
function asyncHandler(handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    handler(req, res).catch(next);
  };
}

export function createRouter(repo: Repo): Router {
  const r = Router();

  // Public: the deploy polls this to see that the new release is running.
  r.get('/health', (_req, res) => {
    res.json({ ok: true, release: config.release });
  });

  // ---------- auth ----------

  r.post('/auth/request-otp', asyncHandler(async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: 'invalid_email' });
    const locale = typeof req.body?.locale === 'string' ? req.body.locale : 'en';
    const result = await requestOtp(repo, email, locale);
    if (result === 'rate_limited') return res.status(429).json({ error: 'rate_limited' });
    if (result === 'cooldown') return res.status(429).json({ error: 'cooldown' });
    res.json({ ok: true });
  }));

  r.post('/auth/verify-otp', (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!email || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'invalid_code' });
    const result = verifyOtp(repo, email, code, {
      device: typeof req.body?.device === 'string' ? req.body.device.slice(0, 200) : null,
      timezone: typeof req.body?.timezone === 'string' ? req.body.timezone : 'Europe/Stockholm',
      locale: typeof req.body?.locale === 'string' ? req.body.locale : 'en',
    });
    if (!result.ok) return res.status(401).json({ error: result.error });
    res.setHeader('Set-Cookie', sessionCookie(result.token, config.sessionAbsoluteMs));
    res.json({ user: publicUser(repo, result.user.id), created: result.created });
  });

  r.post('/auth/logout', requireAuth, (req, res) => {
    if (req.sessionTokenHash) repo.deleteSession(req.sessionTokenHash);
    res.setHeader('Set-Cookie', clearSessionCookie());
    res.json({ ok: true });
  });

  // ---------- me ----------

  function publicUser(rp: Repo, userId: string) {
    const u = rp.findUserById(userId)!;
    return {
      id: u.id,
      email: u.email,
      display_name: u.display_name,
      timezone: u.timezone,
      locale: u.locale,
      onboarded: u.display_name !== null,
      reminders: rp.getReminders(u.id).map(({ slot, local_time, enabled }) => ({ slot, local_time, enabled })),
      excluded_exercise_ids: rp.getExclusions(u.id),
    };
  }

  r.get('/me', requireAuth, (req, res) => {
    res.json({ user: publicUser(repo, req.user!.id) });
  });

  r.put('/me', requireAuth, (req, res) => {
    const { display_name, timezone, locale } = req.body ?? {};
    const fields: { display_name?: string; timezone?: string; locale?: string } = {};
    if (display_name !== undefined) {
      if (typeof display_name !== 'string' || !display_name.trim() || display_name.length > 60) {
        return res.status(400).json({ error: 'invalid_display_name' });
      }
      fields.display_name = display_name.trim();
    }
    if (timezone !== undefined) {
      if (typeof timezone !== 'string' || !isValidTimezone(timezone)) return res.status(400).json({ error: 'invalid_timezone' });
      fields.timezone = timezone;
    }
    if (locale !== undefined) {
      if (locale !== 'sv' && locale !== 'en') return res.status(400).json({ error: 'invalid_locale' });
      fields.locale = locale;
    }
    repo.updateUser(req.user!.id, fields);
    res.json({ user: publicUser(repo, req.user!.id) });
  });

  r.put('/me/reminders', requireAuth, (req, res) => {
    const reminders = req.body?.reminders;
    if (!Array.isArray(reminders) || reminders.length > 2) return res.status(400).json({ error: 'invalid_reminders' });
    for (const rem of reminders) {
      if ((rem.slot !== 1 && rem.slot !== 2) || !TIME_RE.test(rem.local_time) || typeof rem.enabled !== 'boolean') {
        return res.status(400).json({ error: 'invalid_reminders' });
      }
    }
    for (const rem of reminders) repo.upsertReminder(req.user!.id, rem.slot, rem.local_time, rem.enabled);
    res.json({ user: publicUser(repo, req.user!.id) });
  });

  r.put('/me/exercises', requireAuth, (req, res) => {
    const ids = req.body?.excluded_exercise_ids;
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
      return res.status(400).json({ error: 'invalid_exercises' });
    }
    const excluded = new Set(ids.filter((id) => CATALOG_BY_ID.has(id)));
    for (const category of CATEGORIES) {
      if (!pool(category).some((e) => !excluded.has(e.id))) {
        return res.status(400).json({ error: 'min_one_per_category' });
      }
    }
    repo.setExclusions(req.user!.id, [...excluded]);
    res.json({ user: publicUser(repo, req.user!.id) });
  });

  // ---------- catalog ----------

  r.get('/catalog', requireAuth, (_req, res) => {
    res.json({ exercises: CATALOG });
  });

  // ---------- rotation & activities ----------

  function todayPayload({ id: userId, timezone, created_at }: User) {
    const today = localDate(new Date(), timezone);
    const history = repo.activitiesNewestFirst(userId);
    const doneToday = repo.activitiesOnDay(userId, today).map((a) => a.exercise_id);
    const excluded = new Set(repo.getExclusions(userId));
    const items = todayPlan(history, doneToday, excluded);

    // Yesterday, where forgotten exercises can still be checked off: what was
    // completed, or — for skipped categories — the exercise that was due and
    // carried over to today. Hidden (empty) for users who started today.
    const yesterdayDate = addDays(today, -1);
    const first = repo.firstActivityDate(userId);
    let yesterday: TodayItem[] = [];
    if (localDate(new Date(created_at), timezone) < today || (first && first < today)) {
      const doneYesterday = new Map(
        repo
          .activitiesOnDay(userId, yesterdayDate)
          .map((a) => CATALOG_BY_ID.get(a.exercise_id))
          .filter((e) => e !== undefined)
          .map((e) => [e!.category, e!]),
      );
      yesterday = items.map((item) => {
        const done = doneYesterday.get(item.category);
        return { category: item.category, exercise: done ?? item.exercise, done: !!done };
      });
    }

    // Tomorrow: the next exercise in each pool after today's prescription.
    const tomorrow = items.map((item) => ({ category: item.category, exercise: exerciseAfter(item.exercise, excluded) }));

    return {
      today,
      items,
      yesterday,
      tomorrow,
      done_count: doneToday.length,
      daily_target: DAILY_TARGET,
    };
  }

  r.get('/today', requireAuth, (req, res) => {
    res.json(todayPayload(req.user!));
  });

  r.post('/activities', requireAuth, (req, res) => {
    const user = req.user!;
    const category = req.body?.category as Category;
    if (!CATEGORIES.includes(category)) return res.status(400).json({ error: 'invalid_category' });
    const note = typeof req.body?.note === 'string' && req.body.note.trim() ? req.body.note.trim().slice(0, 500) : null;

    // Today unless told otherwise; the only other day still open is yesterday.
    const payload = todayPayload(user);
    const performedOn = req.body?.performed_on ?? payload.today;
    const items =
      performedOn === payload.today ? payload.items
      : performedOn === addDays(payload.today, -1) ? payload.yesterday
      : [];
    const item = items.find((i) => i.category === category);
    if (!item) return res.status(400).json({ error: 'invalid_date' });
    if (item.done) return res.status(409).json({ error: 'already_done' });

    const activity = repo.insertActivity({
      user_id: user.id,
      performed_on: performedOn,
      performed_at: new Date().toISOString(),
      exercise_id: item.exercise.id,
      note,
    });
    res.status(201).json({ activity, ...todayPayload(user) });
  });

  r.get('/activities/day/:date', requireAuth, (req, res) => {
    if (!DATE_RE.test(req.params.date)) return res.status(400).json({ error: 'invalid_date' });
    res.json({ activities: repo.activitiesOnDay(req.user!.id, req.params.date) });
  });

  // ---------- stats ----------

  function statsPayload(userId: string, timezone: string) {
    const today = localDate(new Date(), timezone);
    const from = addDays(today, -370);
    const counts = repo.dayCounts(userId);
    const heatmap: Record<string, number> = {};
    for (const [d, c] of counts) if (d >= from) heatmap[d] = c;
    return {
      today,
      heatmap,
      stats: computeStats(counts, today, repo.firstActivityDate(userId)),
    };
  }

  r.get('/stats', requireAuth, (req, res) => {
    res.json(statsPayload(req.user!.id, req.user!.timezone));
  });

  // ---------- push ----------

  r.get('/push/public-key', requireAuth, (_req, res) => {
    res.json({ key: vapidPublicKey() });
  });

  r.post('/push/subscribe', requireAuth, (req, res) => {
    const sub = req.body?.subscription;
    if (!sub || typeof sub.endpoint !== 'string' || typeof sub.keys !== 'object') {
      return res.status(400).json({ error: 'invalid_subscription' });
    }
    const device = typeof req.body?.device === 'string' ? req.body.device.slice(0, 200) : null;
    repo.upsertPushSubscription(req.user!.id, sub.endpoint, JSON.stringify(sub.keys), device);
    res.json({ ok: true });
  });

  r.post('/push/unsubscribe', requireAuth, (req, res) => {
    if (typeof req.body?.endpoint !== 'string') return res.status(400).json({ error: 'invalid_endpoint' });
    repo.deletePushSubscription(req.user!.id, req.body.endpoint);
    res.json({ ok: true });
  });

  // ---------- teams ----------

  r.get('/teams', requireAuth, (req, res) => {
    res.json({ teams: repo.teamsForUser(req.user!.id) });
  });

  r.post('/teams', requireAuth, (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name || name.length > 60) return res.status(400).json({ error: 'invalid_name' });
    const team = repo.createTeam(name, req.user!.id);
    res.status(201).json({ team });
  });

  function requireActiveMember(req: any, res: any): boolean {
    const m = repo.membership(req.params.id, req.user.id);
    if (!m || m.left_at) {
      res.status(404).json({ error: 'not_found' });
      return false;
    }
    (req as any).teamRole = m.role;
    return true;
  }

  r.get('/teams/:id', requireAuth, (req, res) => {
    if (!requireActiveMember(req, res)) return;
    const team = repo.findTeam(req.params.id)!;
    const today = localDate(new Date(), req.user!.timezone);
    const from = addDays(today, -370);
    res.json({
      team,
      daily_target: DAILY_TARGET,
      role: (req as any).teamRole,
      members: repo.activeMembers(team.id).map((m) => ({
        user_id: m.user_id,
        display_name: m.display_name ?? m.email.split('@')[0],
        role: m.role,
        joined_at: m.joined_at,
      })),
      leaderboard: teamLeaderboard(repo, team.id, today),
      full_team_streak: fullTeamStreak(repo, team.id, today),
      heatmap: teamHeatmap(repo, team.id, from, today),
      pct_week: teamPercentage(repo, team.id, startOfIsoWeek(today), today),
      pct_month: teamPercentage(repo, team.id, startOfMonth(today), today),
      stream: teamStream(repo, team.id),
    });
  });

  r.get('/teams/:id/members/:userId/stats', requireAuth, (req, res) => {
    if (!requireActiveMember(req, res)) return;
    const target = repo.membership(req.params.id, req.params.userId);
    if (!target || target.left_at) return res.status(404).json({ error: 'not_found' });
    const targetUser = repo.findUserById(req.params.userId)!;
    res.json({
      user: { id: targetUser.id, display_name: targetUser.display_name ?? targetUser.email.split('@')[0] },
      ...statsPayload(targetUser.id, targetUser.timezone),
    });
  });

  r.post('/teams/:id/invites', requireAuth, asyncHandler(async (req, res) => {
    if (!requireActiveMember(req, res)) return;
    const email = normalizeEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: 'invalid_email' });
    const team = repo.findTeam(req.params.id)!;
    const existing = repo.findUserByEmail(email);
    if (existing) {
      const m = repo.membership(team.id, existing.id);
      if (m && !m.left_at) return res.status(409).json({ error: 'already_member' });
    }
    const token = randomBytes(24).toString('base64url');
    repo.createInvite(team.id, email, token, req.user!.id, config.inviteTtlMs);
    const inviter = req.user!;
    await sendInviteEmail(email, team.name, inviter.display_name ?? inviter.email, token, inviter.locale);
    res.status(201).json({ ok: true });
  }));

  r.post('/teams/:id/leave', requireAuth, (req, res) => {
    if (!requireActiveMember(req, res)) return;
    repo.leaveTeam(req.params.id, req.user!.id);
    res.json({ ok: true });
  });

  r.delete('/teams/:id/members/:userId', requireAuth, (req, res) => {
    if (!requireActiveMember(req, res)) return;
    if ((req as any).teamRole !== 'owner') return res.status(403).json({ error: 'forbidden' });
    if (req.params.userId === req.user!.id) return res.status(400).json({ error: 'owner_cannot_remove_self' });
    repo.leaveTeam(req.params.id, req.params.userId);
    res.json({ ok: true });
  });

  // ---------- invites ----------

  r.get('/invites/:token', (req, res) => {
    const invite = repo.findInviteByToken(req.params.token);
    if (!invite) return res.status(404).json({ error: 'not_found' });
    const team = repo.findTeam(invite.team_id)!;
    const inviter = repo.findUserById(invite.invited_by);
    const expired = invite.expires_at < new Date().toISOString();
    res.json({
      team_name: team.name,
      inviter_name: inviter?.display_name ?? inviter?.email ?? '',
      email: invite.email,
      valid: !expired && !invite.accepted_at,
      expired,
    });
  });

  r.post('/invites/:token/accept', requireAuth, (req, res) => {
    const invite = repo.findInviteByToken(req.params.token);
    if (!invite) return res.status(404).json({ error: 'not_found' });
    if (invite.accepted_at) return res.status(410).json({ error: 'already_used' });
    if (invite.expires_at < new Date().toISOString()) return res.status(410).json({ error: 'expired' });
    repo.addOrRejoinMember(invite.team_id, req.user!.id);
    repo.markInviteAccepted(invite.id);
    res.json({ team_id: invite.team_id });
  });

  return r;
}
