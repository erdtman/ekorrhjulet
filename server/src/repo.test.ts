import { beforeEach, describe, expect, it } from 'vitest';
import { advance, DAY, HOUR, logDay, memoryRepo, MINUTE, setNow } from './testing/harness.js';
import type { Repo } from './repo.js';
import type { User } from './types.js';

let repo: Repo;
let anna: User;
let bo: User;

beforeEach(() => {
  setNow('2026-07-01T10:00:00Z');
  ({ repo } = memoryRepo());
  anna = repo.createUser('Anna@Example.com', 'Europe/Stockholm', 'sv');
  bo = repo.createUser('bo@example.com', 'UTC', 'en');
});

describe('users', () => {
  it('stores and looks up emails case-insensitively', () => {
    expect(anna.email).toBe('anna@example.com');
    expect(repo.findUserByEmail('ANNA@example.com')?.id).toBe(anna.id);
    expect(() => repo.createUser('anna@EXAMPLE.com', 'UTC', 'en')).toThrow(/UNIQUE/);
  });

  it('updates only the given fields', () => {
    repo.updateUser(anna.id, { display_name: 'Anna' });
    expect(repo.findUserById(anna.id)).toEqual({ ...anna, display_name: 'Anna' });
    repo.updateUser(anna.id, { timezone: 'UTC', locale: 'en' });
    expect(repo.findUserById(anna.id)).toEqual({ ...anna, display_name: 'Anna', timezone: 'UTC', locale: 'en' });
  });

  it('ignores updates to a missing user', () => {
    expect(() => repo.updateUser('nope', { display_name: 'X' })).not.toThrow();
    expect(repo.findUserById('nope')).toBeUndefined();
  });
});

describe('sessions', () => {
  it('sets idle and absolute expiry, and touching slides only the idle one', () => {
    repo.createSession('h', anna.id, 'phone', DAY, 30 * DAY);
    expect(repo.findSession('h')).toMatchObject({
      idle_expires_at: '2026-07-02T10:00:00.000Z',
      absolute_expires_at: '2026-07-31T10:00:00.000Z',
    });
    advance(HOUR);
    repo.touchSession('h', DAY);
    expect(repo.findSession('h')).toMatchObject({
      last_active_at: '2026-07-01T11:00:00.000Z',
      idle_expires_at: '2026-07-02T11:00:00.000Z',
      absolute_expires_at: '2026-07-31T10:00:00.000Z',
    });
  });

  it('purges sessions past either limit and keeps live ones', () => {
    repo.createSession('idle-expired', anna.id, null, HOUR, 30 * DAY);
    repo.createSession('absolute-expired', anna.id, null, 30 * DAY, HOUR);
    repo.createSession('live', anna.id, null, DAY, 30 * DAY);
    advance(2 * HOUR);
    repo.deleteExpiredSessions();
    expect(['idle-expired', 'absolute-expired', 'live'].filter((h) => repo.findSession(h))).toEqual(['live']);
  });
});

describe('OTP codes', () => {
  it('returns the newest code and counts only recent ones for that email', () => {
    repo.createOtp('a@example.com', 'first', 10 * MINUTE);
    advance(50 * MINUTE);
    repo.createOtp('A@example.com', 'second', 10 * MINUTE);
    repo.createOtp('b@example.com', 'other', 10 * MINUTE);
    expect(repo.latestOtp('a@example.com')).toMatchObject({ code_hash: 'second', attempts: 0, used: 0 });
    const since = (ms: number) => new Date(Date.now() - ms).toISOString();
    expect(repo.countRecentOtps('a@example.com', since(HOUR))).toBe(2);
    expect(repo.countRecentOtps('a@example.com', since(30 * MINUTE))).toBe(1);
  });

  it('tracks attempts and use per code', () => {
    repo.createOtp('a@example.com', 'x', MINUTE);
    const { rowid } = repo.latestOtp('a@example.com')!;
    repo.bumpOtpAttempts(rowid);
    repo.bumpOtpAttempts(rowid);
    repo.markOtpUsed(rowid);
    expect(repo.latestOtp('a@example.com')).toMatchObject({ attempts: 2, used: 1 });
  });
});

describe('activities', () => {
  it('returns history newest first, latest insert winning ties, and honors the limit', () => {
    logDay(repo, anna.id, '2026-06-30', 2);
    const at = '2026-07-01T06:00:00.000Z';
    for (const exercise_id of ['bal-plank', 'ben-squat']) {
      repo.insertActivity({ user_id: anna.id, performed_on: '2026-07-01', performed_at: at, exercise_id, note: null });
    }
    expect(repo.activitiesNewestFirst(anna.id).map((a) => a.exercise_id)).toEqual([
      'ben-squat', 'bal-plank', 'bal-plank', 'tryck-diamond-pushup',
    ]);
    expect(repo.activitiesNewestFirst(anna.id, 1)).toHaveLength(1);
  });

  it('never leaks another user into history, counts or first date', () => {
    logDay(repo, anna.id, '2026-06-30');
    expect(repo.activitiesNewestFirst(bo.id)).toEqual([]);
    expect(repo.activitiesOnDay(bo.id, '2026-06-30')).toEqual([]);
    expect(repo.countOnDay(bo.id, '2026-06-30')).toBe(0);
    expect(repo.dayCounts(bo.id).size).toBe(0);
    expect(repo.firstActivityDate(bo.id)).toBeNull();
  });

  it('aggregates counts per local day, optionally from a date', () => {
    logDay(repo, anna.id, '2026-06-28', 1);
    logDay(repo, anna.id, '2026-06-30', 4);
    expect(repo.dayCounts(anna.id)).toEqual(new Map([['2026-06-28', 1], ['2026-06-30', 4]]));
    expect(repo.dayCounts(anna.id, '2026-06-29')).toEqual(new Map([['2026-06-30', 4]]));
    expect(repo.dayCounts(anna.id, '2026-06-30').size).toBe(1); // inclusive
    expect(repo.firstActivityDate(anna.id)).toBe('2026-06-28');
  });
});

describe('exercise exclusions', () => {
  it('replaces the whole set, per user', () => {
    repo.setExclusions(anna.id, ['bal-plank', 'ben-squat']);
    repo.setExclusions(bo.id, ['drag-chin-ups']);
    repo.setExclusions(anna.id, ['bal-side-plank']);
    expect(repo.getExclusions(anna.id)).toEqual(['bal-side-plank']);
    expect(repo.getExclusions(bo.id)).toEqual(['drag-chin-ups']);
  });

  it('rolls back when an insert fails, keeping the previous set', () => {
    repo.setExclusions(anna.id, ['bal-plank']);
    expect(() => repo.setExclusions(anna.id, ['ben-squat', 'ben-squat'])).toThrow(/UNIQUE/);
    expect(repo.getExclusions(anna.id)).toEqual(['bal-plank']);
  });
});

describe('reminders', () => {
  it('upserts per slot, returns them in slot order with booleans, and keeps last_sent_on', () => {
    repo.upsertReminder(anna.id, 2, '19:00', false);
    repo.upsertReminder(anna.id, 1, '07:00', true);
    repo.markReminderSent(anna.id, 1, '2026-07-01');
    repo.upsertReminder(anna.id, 1, '08:00', true);
    expect(repo.getReminders(anna.id)).toEqual([
      { user_id: anna.id, slot: 1, local_time: '08:00', enabled: true, last_sent_on: '2026-07-01' },
      { user_id: anna.id, slot: 2, local_time: '19:00', enabled: false, last_sent_on: null },
    ]);
  });

  it('lists only enabled reminders, joined with timezone and locale', () => {
    repo.upsertReminder(anna.id, 1, '07:00', true);
    repo.upsertReminder(bo.id, 1, '07:00', false);
    expect(repo.allEnabledReminders()).toEqual([
      expect.objectContaining({ user_id: anna.id, slot: 1, timezone: 'Europe/Stockholm', locale: 'sv', enabled: true }),
    ]);
  });
});

describe('push subscriptions', () => {
  it('hands an endpoint over to whoever subscribed last (shared device)', () => {
    repo.upsertPushSubscription(anna.id, 'https://push/1', '{"k":1}', 'phone');
    repo.upsertPushSubscription(bo.id, 'https://push/1', '{"k":2}', 'phone');
    expect(repo.pushSubscriptions(anna.id)).toEqual([]);
    expect(repo.pushSubscriptions(bo.id)).toEqual([{ endpoint: 'https://push/1', keys_json: '{"k":2}' }]);
  });

  it("does not let one user delete another's subscription", () => {
    repo.upsertPushSubscription(anna.id, 'https://push/1', '{}', null);
    repo.deletePushSubscription(bo.id, 'https://push/1');
    expect(repo.pushSubscriptions(anna.id)).toHaveLength(1);
    repo.deletePushSubscription(anna.id, 'https://push/1');
    expect(repo.pushSubscriptions(anna.id)).toHaveLength(0);
  });
});

describe('teams', () => {
  it('makes the creator owner and lists teams with active member counts', () => {
    const team = repo.createTeam('Squirrels', anna.id);
    repo.addOrRejoinMember(team.id, bo.id);
    expect(repo.teamsForUser(anna.id)).toEqual([{ ...team, role: 'owner', member_count: 2 }]);
    expect(repo.teamsForUser(bo.id)).toEqual([{ ...team, role: 'member', member_count: 2 }]);
    repo.leaveTeam(team.id, bo.id);
    expect(repo.teamsForUser(anna.id)[0].member_count).toBe(1);
    expect(repo.teamsForUser(bo.id)).toEqual([]);
    expect(repo.activeMembers(team.id).map((m) => m.user_id)).toEqual([anna.id]);
  });

  it('restarts the join date on rejoin but not when already a member', () => {
    const team = repo.createTeam('Squirrels', anna.id);
    repo.addOrRejoinMember(team.id, bo.id);
    advance(DAY);
    repo.addOrRejoinMember(team.id, bo.id);
    expect(repo.membership(team.id, bo.id)).toMatchObject({ joined_at: '2026-07-01T10:00:00.000Z', left_at: null });
    repo.leaveTeam(team.id, bo.id);
    expect(repo.membership(team.id, bo.id)?.left_at).toBe('2026-07-02T10:00:00.000Z');
    advance(DAY);
    repo.addOrRejoinMember(team.id, bo.id);
    expect(repo.membership(team.id, bo.id)).toMatchObject({ joined_at: '2026-07-03T10:00:00.000Z', left_at: null });
  });

  it('keeps the original leave date when leaving twice', () => {
    const team = repo.createTeam('Squirrels', anna.id);
    repo.addOrRejoinMember(team.id, bo.id);
    repo.leaveTeam(team.id, bo.id);
    advance(DAY);
    repo.leaveTeam(team.id, bo.id);
    expect(repo.membership(team.id, bo.id)?.left_at).toBe('2026-07-01T10:00:00.000Z');
  });
});

describe('invites', () => {
  it('stores a lowercased email and expiry, and records acceptance', () => {
    const team = repo.createTeam('Squirrels', anna.id);
    const id = repo.createInvite(team.id, 'New@Example.com', 'tok', anna.id, 14 * DAY);
    expect(repo.findInviteByToken('tok')).toMatchObject({
      id, team_id: team.id, email: 'new@example.com', expires_at: '2026-07-15T10:00:00.000Z', accepted_at: null,
    });
    repo.markInviteAccepted(id);
    expect(repo.findInviteByToken('tok')?.accepted_at).toBe('2026-07-01T10:00:00.000Z');
    expect(repo.findInviteByToken('other')).toBeUndefined();
  });
});
