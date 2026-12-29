import { randomUUID } from 'node:crypto';
import type { DB } from './db.js';
import type { Activity, Reminder, Team, TeamMembership, User } from './types.js';

/** Typed data-access layer. All timestamps are UTC ISO strings. */

const now = () => new Date().toISOString();

export class Repo {
  constructor(private db: DB) {}

  // --- users ---

  findUserByEmail(email: string): User | undefined {
    return this.db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase()) as User | undefined;
  }

  findUserById(id: string): User | undefined {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as User | undefined;
  }

  createUser(email: string, timezone: string, locale: string): User {
    const user: User = {
      id: randomUUID(),
      email: email.toLowerCase(),
      display_name: null,
      timezone,
      locale,
      created_at: now(),
    };
    this.db
      .prepare('INSERT INTO users (id, email, display_name, timezone, locale, created_at) VALUES (@id, @email, @display_name, @timezone, @locale, @created_at)')
      .run(user);
    return user;
  }

  updateUser(id: string, fields: { display_name?: string; timezone?: string; locale?: string }): void {
    const user = this.findUserById(id);
    if (!user) return;
    this.db
      .prepare('UPDATE users SET display_name = ?, timezone = ?, locale = ? WHERE id = ?')
      .run(fields.display_name ?? user.display_name, fields.timezone ?? user.timezone, fields.locale ?? user.locale, id);
  }

  // --- sessions ---

  createSession(tokenHash: string, userId: string, device: string | null, idleMs: number, absoluteMs: number): void {
    const t = Date.now();
    this.db
      .prepare('INSERT INTO sessions (token_hash, user_id, device, created_at, last_active_at, idle_expires_at, absolute_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(tokenHash, userId, device, now(), now(), new Date(t + idleMs).toISOString(), new Date(t + absoluteMs).toISOString());
  }

  findSession(tokenHash: string): { token_hash: string; user_id: string; last_active_at: string; idle_expires_at: string; absolute_expires_at: string } | undefined {
    return this.db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(tokenHash) as any;
  }

  touchSession(tokenHash: string, idleMs: number): void {
    this.db
      .prepare('UPDATE sessions SET last_active_at = ?, idle_expires_at = ? WHERE token_hash = ?')
      .run(now(), new Date(Date.now() + idleMs).toISOString(), tokenHash);
  }

  deleteSession(tokenHash: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  deleteExpiredSessions(): void {
    const n = now();
    this.db.prepare('DELETE FROM sessions WHERE idle_expires_at < ? OR absolute_expires_at < ?').run(n, n);
  }

  // --- OTP ---

  countRecentOtps(email: string, sinceIso: string): number {
    const r = this.db.prepare('SELECT COUNT(*) c FROM otp_codes WHERE email = ? AND created_at > ?').get(email.toLowerCase(), sinceIso) as { c: number };
    return r.c;
  }

  latestOtp(email: string): { code_hash: string; created_at: string; expires_at: string; attempts: number; used: number; rowid: number } | undefined {
    return this.db
      .prepare('SELECT rowid, * FROM otp_codes WHERE email = ? ORDER BY created_at DESC LIMIT 1')
      .get(email.toLowerCase()) as any;
  }

  createOtp(email: string, codeHash: string, ttlMs: number): void {
    this.db
      .prepare('INSERT INTO otp_codes (email, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .run(email.toLowerCase(), codeHash, now(), new Date(Date.now() + ttlMs).toISOString());
  }

  bumpOtpAttempts(rowid: number): void {
    this.db.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE rowid = ?').run(rowid);
  }

  markOtpUsed(rowid: number): void {
    this.db.prepare('UPDATE otp_codes SET used = 1 WHERE rowid = ?').run(rowid);
  }

  // --- activities ---

  insertActivity(a: Omit<Activity, 'id'>): Activity {
    const activity: Activity = { ...a, id: randomUUID() };
    this.db
      .prepare('INSERT INTO activities (id, user_id, performed_on, performed_at, exercise_id, note) VALUES (?, ?, ?, ?, ?, ?)')
      .run(activity.id, activity.user_id, activity.performed_on, activity.performed_at, activity.exercise_id, activity.note);
    return activity;
  }

  activitiesNewestFirst(userId: string, limit = 1000): Activity[] {
    return this.db
      .prepare('SELECT * FROM activities WHERE user_id = ? ORDER BY performed_at DESC, rowid DESC LIMIT ?')
      .all(userId, limit) as Activity[];
  }

  activitiesOnDay(userId: string, date: string): Activity[] {
    return this.db
      .prepare('SELECT * FROM activities WHERE user_id = ? AND performed_on = ? ORDER BY performed_at')
      .all(userId, date) as Activity[];
  }

  countOnDay(userId: string, date: string): number {
    const r = this.db.prepare('SELECT COUNT(*) c FROM activities WHERE user_id = ? AND performed_on = ?').get(userId, date) as { c: number };
    return r.c;
  }

  dayCounts(userId: string, from?: string): Map<string, number> {
    const rows = (
      from
        ? this.db.prepare('SELECT performed_on d, COUNT(*) c FROM activities WHERE user_id = ? AND performed_on >= ? GROUP BY performed_on').all(userId, from)
        : this.db.prepare('SELECT performed_on d, COUNT(*) c FROM activities WHERE user_id = ? GROUP BY performed_on').all(userId)
    ) as { d: string; c: number }[];
    return new Map(rows.map((r) => [r.d, r.c]));
  }

  firstActivityDate(userId: string): string | null {
    const r = this.db.prepare('SELECT MIN(performed_on) d FROM activities WHERE user_id = ?').get(userId) as { d: string | null };
    return r.d;
  }

  // --- exercise selection (stored as exclusions; default = all enabled) ---

  getExclusions(userId: string): string[] {
    const rows = this.db.prepare('SELECT exercise_id FROM user_exercise_exclusions WHERE user_id = ?').all(userId) as { exercise_id: string }[];
    return rows.map((r) => r.exercise_id);
  }

  setExclusions(userId: string, exerciseIds: string[]): void {
    const del = this.db.prepare('DELETE FROM user_exercise_exclusions WHERE user_id = ?');
    const ins = this.db.prepare('INSERT INTO user_exercise_exclusions (user_id, exercise_id) VALUES (?, ?)');
    const tx = this.db.transaction(() => {
      del.run(userId);
      for (const id of exerciseIds) ins.run(userId, id);
    });
    tx();
  }

  // --- reminders ---

  getReminders(userId: string): Reminder[] {
    const rows = this.db.prepare('SELECT * FROM reminders WHERE user_id = ? ORDER BY slot').all(userId) as any[];
    return rows.map((r) => ({ ...r, enabled: !!r.enabled }));
  }

  upsertReminder(userId: string, slot: 1 | 2, localTime: string, enabled: boolean): void {
    this.db
      .prepare(`INSERT INTO reminders (user_id, slot, local_time, enabled) VALUES (?, ?, ?, ?)
                ON CONFLICT(user_id, slot) DO UPDATE SET local_time = excluded.local_time, enabled = excluded.enabled`)
      .run(userId, slot, localTime, enabled ? 1 : 0);
  }

  allEnabledReminders(): (Reminder & { timezone: string; locale: string; email: string })[] {
    const rows = this.db
      .prepare(`SELECT r.*, u.timezone, u.locale, u.email FROM reminders r JOIN users u ON u.id = r.user_id WHERE r.enabled = 1`)
      .all() as any[];
    return rows.map((r) => ({ ...r, enabled: true }));
  }

  markReminderSent(userId: string, slot: number, date: string): void {
    this.db.prepare('UPDATE reminders SET last_sent_on = ? WHERE user_id = ? AND slot = ?').run(date, userId, slot);
  }

  // --- push subscriptions ---

  upsertPushSubscription(userId: string, endpoint: string, keysJson: string, device: string | null): void {
    this.db
      .prepare(`INSERT INTO push_subscriptions (id, user_id, endpoint, keys_json, device, created_at) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, keys_json = excluded.keys_json, device = excluded.device`)
      .run(randomUUID(), userId, endpoint, keysJson, device, now());
  }

  deletePushSubscription(userId: string, endpoint: string): void {
    this.db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(userId, endpoint);
  }

  deletePushSubscriptionByEndpoint(endpoint: string): void {
    this.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
  }

  pushSubscriptions(userId: string): { endpoint: string; keys_json: string }[] {
    return this.db.prepare('SELECT endpoint, keys_json FROM push_subscriptions WHERE user_id = ?').all(userId) as any[];
  }

  // --- teams ---

  createTeam(name: string, ownerId: string): Team {
    const team: Team = { id: randomUUID(), name, created_at: now() };
    this.db.prepare('INSERT INTO teams (id, name, created_at) VALUES (?, ?, ?)').run(team.id, team.name, team.created_at);
    this.db
      .prepare('INSERT INTO team_memberships (team_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)')
      .run(team.id, ownerId, 'owner', now());
    return team;
  }

  findTeam(id: string): Team | undefined {
    return this.db.prepare('SELECT * FROM teams WHERE id = ?').get(id) as Team | undefined;
  }

  teamsForUser(userId: string): (Team & { role: string; member_count: number })[] {
    return this.db
      .prepare(`SELECT t.*, m.role,
                  (SELECT COUNT(*) FROM team_memberships m2 WHERE m2.team_id = t.id AND m2.left_at IS NULL) member_count
                FROM teams t JOIN team_memberships m ON m.team_id = t.id
                WHERE m.user_id = ? AND m.left_at IS NULL ORDER BY t.created_at`)
      .all(userId) as any[];
  }

  membership(teamId: string, userId: string): TeamMembership | undefined {
    return this.db
      .prepare('SELECT * FROM team_memberships WHERE team_id = ? AND user_id = ?')
      .get(teamId, userId) as TeamMembership | undefined;
  }

  activeMembers(teamId: string): (TeamMembership & { display_name: string | null; email: string; timezone: string })[] {
    return this.db
      .prepare(`SELECT m.*, u.display_name, u.email, u.timezone FROM team_memberships m JOIN users u ON u.id = m.user_id
                WHERE m.team_id = ? AND m.left_at IS NULL ORDER BY m.joined_at`)
      .all(teamId) as any[];
  }

  addOrRejoinMember(teamId: string, userId: string): void {
    const existing = this.membership(teamId, userId);
    if (existing) {
      if (existing.left_at) {
        this.db.prepare('UPDATE team_memberships SET left_at = NULL, joined_at = ? WHERE team_id = ? AND user_id = ?').run(now(), teamId, userId);
      }
      return;
    }
    this.db.prepare('INSERT INTO team_memberships (team_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(teamId, userId, 'member', now());
  }

  leaveTeam(teamId: string, userId: string): void {
    this.db.prepare('UPDATE team_memberships SET left_at = ? WHERE team_id = ? AND user_id = ? AND left_at IS NULL').run(now(), teamId, userId);
  }

  // --- invites ---

  createInvite(teamId: string, email: string, token: string, invitedBy: string, ttlMs: number): string {
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO team_invites (id, team_id, email, token, invited_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, teamId, email.toLowerCase(), token, invitedBy, now(), new Date(Date.now() + ttlMs).toISOString());
    return id;
  }

  findInviteByToken(token: string): { id: string; team_id: string; email: string; token: string; invited_by: string; expires_at: string; accepted_at: string | null } | undefined {
    return this.db.prepare('SELECT * FROM team_invites WHERE token = ?').get(token) as any;
  }

  markInviteAccepted(id: string): void {
    this.db.prepare('UPDATE team_invites SET accepted_at = ? WHERE id = ?').run(now(), id);
  }
}
