import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  api,
  ApiError,
  type Activity,
  type ApiUser,
  type Exercise,
  type StatsPayload,
  type StreamItem,
  type TeamDetail,
  type TeamSummary,
  type TodayPayload,
} from '../../client/src/api.js';
import { createTestApp, logDay, otpFrom, setNow, type TestApp } from '../../server/src/testing/harness.js';

/**
 * Runs the client's API module, unmodified, against the real server. The client
 * declares response types by hand, so this is what catches a renamed field, a
 * changed route or a changed error code on either side.
 */

/**
 * Forces an expectation to name every field of the client's type: adding a
 * field to api.ts fails the type check here until the server is shown to send it.
 */
type Shape<T> = { [K in keyof Required<T>]: unknown };

const string = expect.any(String);
const number = expect.any(Number);
const boolean = expect.any(Boolean);
const array = expect.any(Array);

const EXERCISE: Shape<Exercise> = {
  id: string, category: string, pool_order: number, name_sv: string, name_en: string,
  video_url: string, notes_sv: string, notes_en: string,
};
const USER: Shape<ApiUser> = {
  id: string, email: string, display_name: string, timezone: string, locale: string,
  onboarded: boolean, reminders: array, excluded_exercise_ids: array,
};
const TODAY: Shape<TodayPayload> = {
  today: string, items: array, yesterday: array, tomorrow: array, done_count: number, daily_target: 4,
};
const ACTIVITY: Shape<Activity> = { id: string, performed_on: string, performed_at: string, exercise_id: string, note: null };
const STATS: Shape<StatsPayload> = {
  today: string,
  heatmap: expect.any(Object),
  stats: {
    current_streak: number, longest_streak_all_time: number, longest_streak_year: number, longest_streak_month: number,
    pct_week: number, pct_month: number, pct_year: number, pct_prev_week: number, pct_prev_month: number, pct_prev_year: number,
  } satisfies Shape<StatsPayload['stats']>,
};

let t: TestApp;
let server: Server;
const realFetch = globalThis.fetch;
const cookies = new Map<string, string>(); // one session per simulated browser
let browser = '';
const called = new Set<string>();

/** The client API, recording which methods the suite has exercised. */
const client = new Proxy(api, {
  get(target, name: string) {
    called.add(name);
    return target[name as keyof typeof api];
  },
});

async function signIn(as: string): Promise<ApiUser> {
  browser = as;
  const email = `${as}@example.com`;
  expect(await client.requestOtp(email, 'en')).toEqual({ ok: true });
  const { user } = await client.verifyOtp(email, otpFrom(t.mails().at(-1)), 'UTC', 'en', 'contract test');
  return user;
}

beforeAll(async () => {
  setNow('2026-07-01T10:00:00Z');
  t = createTestApp();
  server = t.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // What a browser adds to the client's relative, same-origin requests.
  globalThis.fetch = async (path, init) => {
    const headers = new Headers(init?.headers);
    if (cookies.has(browser)) headers.set('cookie', cookies.get(browser)!);
    const res = await realFetch(origin + path, { ...init, headers });
    const cookie = res.headers.get('set-cookie');
    if (cookie) cookies.set(browser, cookie.split(';')[0]);
    return res;
  };
});

afterAll(() => {
  globalThis.fetch = realFetch;
  server.close();
});

// One continuous story: each step relies on the ones before it.
describe.sequential('client API against the real server', () => {
  let anna: ApiUser;
  let teamId: string;

  it('signs in and loads the user', async () => {
    anna = await signIn('anna');
    expect(anna).toMatchObject({ ...USER, display_name: null, onboarded: false });
    expect(await client.me()).toEqual({ user: anna });
  });

  it('saves profile, exercises and reminders', async () => {
    expect((await client.updateMe({ display_name: 'Anna', timezone: 'Europe/Stockholm', locale: 'sv' })).user).toMatchObject(USER);
    expect((await client.updateExercises(['bal-plank'])).user.excluded_exercise_ids).toEqual(['bal-plank']);
    const reminders = [{ slot: 1, local_time: '07:00', enabled: true }, { slot: 2, local_time: '19:00', enabled: false }] as const;
    // What comes back must be accepted when sent again: settings autosave relies on it.
    const { user } = await client.updateReminders([...reminders]);
    expect(user.reminders).toEqual(reminders);
    expect((await client.updateReminders(user.reminders)).user).toEqual(user);
  });

  it('loads the catalog', async () => {
    const { exercises } = await client.catalog();
    for (const e of exercises) expect(e).toMatchObject(EXERCISE);
  });

  it('shows today and logs an activity', async () => {
    logDay(t.repo, anna.id, '2026-06-30', 2); // so that yesterday is present
    const before = await client.today();
    expect(before).toMatchObject(TODAY);
    expect(before.items[0]).toMatchObject({ category: 'tryck', exercise: EXERCISE, done: false });
    expect(before.yesterday[0]).toMatchObject({ category: 'tryck', exercise: EXERCISE, done: true });
    expect(before.tomorrow[0]).toMatchObject({ category: 'tryck', exercise: EXERCISE });
    const after = await client.logActivity('tryck');
    expect(after).toMatchObject({ ...TODAY, done_count: 1, activity: ACTIVITY });
    expect((await client.dayActivities('2026-07-01')).activities).toEqual([after.activity]);
  });

  it('logs a forgotten exercise for yesterday', async () => {
    const { activity, yesterday } = await client.logActivity('ben', '2026-06-30');
    expect(activity).toMatchObject({ ...ACTIVITY, performed_on: '2026-06-30' });
    expect(yesterday.map((y) => y.done)).toEqual([true, true, true, false]);
  });

  it('loads statistics', async () => {
    expect(await client.stats()).toMatchObject(STATS);
  });

  it('manages push subscriptions', async () => {
    expect(await client.pushPublicKey()).toEqual({ key: string });
    const subscription = { endpoint: 'https://push.example/1', keys: { p256dh: 'k', auth: 'a' } };
    expect(await client.pushSubscribe(subscription, 'phone')).toEqual({ ok: true });
    expect(await client.pushUnsubscribe(subscription.endpoint)).toEqual({ ok: true });
    expect(t.repo.pushSubscriptions(anna.id)).toEqual([]);
  });

  it('creates a team, invites someone, and they join', async () => {
    teamId = (await client.createTeam('Squirrels')).team.id;
    const summary: Shape<TeamSummary> = { id: teamId, name: 'Squirrels', role: 'owner', member_count: 1 };
    expect((await client.teams()).teams).toEqual([expect.objectContaining(summary)]);
    expect(await client.invite(teamId, 'bo@example.com')).toEqual({ ok: true });
    const token = t.mails().at(-1)!.text.match(/#\/join\/([\w-]+)/)![1];

    await signIn('bo');
    expect(await client.inviteInfo(token)).toEqual({
      team_name: 'Squirrels', inviter_name: 'Anna', email: 'bo@example.com', valid: true, expired: false,
    });
    expect(await client.acceptInvite(token)).toEqual({ team_id: teamId });
  });

  it('shows the team and a teammate', async () => {
    for (const category of ['bal', 'ben', 'drag'] as const) {
      browser = 'anna';
      await client.logActivity(category);
    }
    const detail: Shape<TeamDetail> = {
      team: expect.objectContaining({ id: teamId, name: 'Squirrels' }),
      daily_target: 4,
      role: 'owner',
      members: expect.arrayContaining([{ user_id: anna.id, display_name: 'Anna', role: 'owner', joined_at: string }]),
      leaderboard: expect.arrayContaining([{ user_id: anna.id, display_name: 'Anna', current_streak: 1, today_count: 4 }]),
      full_team_streak: number,
      heatmap: expect.arrayContaining([{ date: '2026-07-01', active: 2, full: 1, share: 0.5 }]),
      pct_week: number,
      pct_month: number,
      stream: array,
    };
    const { stream, ...rest } = await client.teamDetail(teamId);
    expect({ ...rest, stream }).toMatchObject(detail);
    const common = { at: string, user_id: anna.id, display_name: 'Anna' } satisfies Partial<StreamItem>;
    expect(stream).toContainEqual({ ...common, type: 'join' });
    expect(stream).toContainEqual({ ...common, type: 'activity', exercise_id: string, completed_day: true });
    expect(await client.memberStats(teamId, anna.id)).toMatchObject({ ...STATS, user: { id: anna.id, display_name: 'Anna' } });
  });

  it('removes a member and leaves', async () => {
    const bo = t.repo.findUserByEmail('bo@example.com')!;
    expect(await client.removeMember(teamId, bo.id)).toEqual({ ok: true });
    expect(await client.leaveTeam(teamId)).toEqual({ ok: true });
    expect(await client.teams()).toEqual({ teams: [] });
  });

  it('signs out', async () => {
    expect(await client.logout()).toEqual({ ok: true });
    await expect(client.me()).rejects.toMatchObject({ status: 401 });
  });

  it('has exercised every method the client offers', () => {
    expect([...called].sort()).toEqual(Object.keys(api).sort());
  });
});

// The views switch on these codes to choose a message.
describe('error codes the client handles', () => {
  const code = (p: Promise<unknown>) => p.then(() => 'no error', (e) => (e instanceof ApiError ? e.code : e));

  it('login', async () => {
    browser = 'eve';
    expect(await code(client.requestOtp('nope', 'en'))).toBe('invalid_email');
    await client.requestOtp('eve@example.com', 'en');
    expect(await code(client.requestOtp('eve@example.com', 'en'))).toBe('cooldown');
    const right = otpFrom(t.mails().at(-1));
    const wrong = right === '000000' ? '000001' : '000000';
    const verify = (otp: string) => code(client.verifyOtp('eve@example.com', otp, 'UTC', 'en', ''));
    for (let i = 0; i < 5; i++) expect(await verify(wrong)).toBe('invalid_code');
    expect(await verify(right)).toBe('too_many_attempts');
    setNow('2026-07-01T11:00:00Z');
    expect(await verify(right)).toBe('expired');
  });

  it('teams and invites', async () => {
    setNow('2026-07-01T12:00:00Z');
    await signIn('anna');
    const { team } = await client.createTeam('Second');
    expect(await code(client.invite(team.id, 'nope'))).toBe('invalid_email');
    expect(await code(client.invite(team.id, 'anna@example.com'))).toBe('already_member');
    await client.invite(team.id, 'fay@example.com');
    const token = t.mails().at(-1)!.text.match(/#\/join\/([\w-]+)/)![1];
    await signIn('fay');
    await client.acceptInvite(token);
    expect(await code(client.acceptInvite(token))).toBe('already_used');
    await client.invite(team.id, 'gus@example.com');
    const stale = t.mails().at(-1)!.text.match(/#\/join\/([\w-]+)/)![1];
    setNow('2026-07-16T12:00:00Z');
    await signIn('gus');
    expect(await code(client.acceptInvite(stale))).toBe('expired');
  });
});
