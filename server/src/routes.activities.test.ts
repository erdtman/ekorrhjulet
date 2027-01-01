import { beforeEach, describe, expect, it } from 'vitest';
import { pool } from './catalog.js';
import { advance, createTestApp, DAY, HOUR, logDay, setNow, type Client, type TestApp } from './testing/harness.js';
import { CATEGORIES } from './types.js';

let t: TestApp;
let anna: Client;

beforeEach(async () => {
  setNow('2026-07-01T10:00:00Z');
  t = createTestApp();
  anna = await t.login('anna@example.com');
});

const today = async (client = anna) => (await client.get('/api/today').expect(200)).body;
const log = (category: string, body: object = {}) => anna.post('/api/activities').send({ category, ...body });
const ids = (items: { exercise: { id: string } }[]) => items.map((i) => i.exercise.id);
const poolIds = (step: number) => CATEGORIES.map((c) => pool(c)[step].id);

describe('GET /today', () => {
  it('starts a new user on the first exercise of each category, with no yesterday', async () => {
    const body = await today();
    expect(body).toMatchObject({ today: '2026-07-01', done_count: 0, daily_target: 4, yesterday: [] });
    expect(body.items.map((i: any) => [i.category, i.done])).toEqual(CATEGORIES.map((c) => [c, false]));
    expect(ids(body.items)).toEqual(poolIds(0));
    expect(ids(body.tomorrow)).toEqual(poolIds(1));
  });

  it('still has no yesterday once the very first exercise is logged', async () => {
    await log('tryck').expect(201);
    expect((await today()).yesterday).toEqual([]);
  });

  it('uses the user’s timezone to decide which day it is', async () => {
    setNow('2026-07-01T23:00:00Z');
    expect((await today()).today).toBe('2026-07-02'); // Stockholm
    const bo = await t.login('bo@example.com', { timezone: 'America/New_York' });
    expect((await today(bo)).today).toBe('2026-07-01');
  });

  it('shows yesterday’s results, carrying skipped exercises over to today', async () => {
    await log('tryck').expect(201);
    await log('bal').expect(201);
    advance(DAY);
    const body = await today();
    expect(body.done_count).toBe(0);
    expect(body.yesterday.map((y: any) => [y.category, y.exercise.id, y.done])).toEqual([
      ['tryck', pool('tryck')[0].id, true],
      ['bal', pool('bal')[0].id, true],
      ['ben', pool('ben')[0].id, false],
      ['drag', pool('drag')[0].id, false],
    ]);
    // Done ones advance; skipped ones are prescribed again.
    expect(ids(body.items)).toEqual([pool('tryck')[1].id, pool('bal')[1].id, pool('ben')[0].id, pool('drag')[0].id]);
  });

  it('shows yesterday as missed to someone who joined then but logged nothing', async () => {
    advance(DAY);
    expect((await today()).yesterday.map((y: any) => [y.exercise.id, y.done])).toEqual(poolIds(0).map((id) => [id, false]));
  });

  it('shows yesterday as missed after a gap', async () => {
    logDay(t.repo, anna.user.id, '2026-06-20');
    const body = await today();
    expect(body.yesterday.every((y: any) => !y.done)).toBe(true);
    expect(ids(body.yesterday)).toEqual(poolIds(1));
  });
});

describe('POST /activities', () => {
  it('logs the prescribed exercise now and returns the updated day', async () => {
    const res = await log('ben', { note: '  felt strong  ' }).expect(201);
    expect(res.body.activity).toEqual({
      id: expect.any(String),
      user_id: anna.user.id,
      performed_on: '2026-07-01',
      performed_at: '2026-07-01T10:00:00.000Z',
      exercise_id: pool('ben')[0].id,
      note: 'felt strong',
    });
    expect(res.body.done_count).toBe(1);
    expect(res.body.items[2]).toMatchObject({ category: 'ben', done: true, exercise: { id: pool('ben')[0].id } });
  });

  it('ignores client-supplied exercise and time: no swapping', async () => {
    const res = await log('ben', { exercise_id: 'ben-step-ups', performed_at: '2020-01-01T00:00:00Z' });
    expect(res.body.activity).toMatchObject({ exercise_id: pool('ben')[0].id, performed_on: '2026-07-01' });
  });

  it('dates the activity by the user’s local day', async () => {
    setNow('2026-07-01T22:30:00Z'); // 00:30 on the 2nd in Stockholm
    expect((await log('bal').expect(201)).body.activity).toMatchObject({
      performed_on: '2026-07-02',
      performed_at: '2026-07-01T22:30:00.000Z',
    });
  });

  it('allows each category once per local day', async () => {
    await log('tryck').expect(201);
    await log('tryck').expect(409, { error: 'already_done' });
    advance(12 * HOUR); // 00:00 next day in Stockholm
    await log('tryck').expect(201);
    expect(t.repo.dayCounts(anna.user.id)).toEqual(new Map([['2026-07-01', 1], ['2026-07-02', 1]]));
  });

  it.each([undefined, 'armar', 1, null, ['tryck']])('rejects category %j', async (category) => {
    await anna.post('/api/activities').send({ category }).expect(400, { error: 'invalid_category' });
  });

  it.each([['   ', null], [42, null], ['x'.repeat(600), 'x'.repeat(500)]])('normalizes note %j', async (note, stored) => {
    expect((await log('bal', { note }).expect(201)).body.activity.note).toBe(stored);
  });

  it('completes the day at four and rotates every pool the next day', async () => {
    for (const c of CATEGORIES) await log(c).expect(201);
    const done = await today();
    expect(done.done_count).toBe(4);
    expect(done.items.every((i: any) => i.done)).toBe(true);
    expect(ids(done.tomorrow)).toEqual(poolIds(1));
    advance(DAY);
    // What was announced as "tomorrow" is what actually gets prescribed.
    expect(ids((await today()).items)).toEqual(ids(done.tomorrow));
  });

  it('is append-only: no route edits or deletes an activity', async () => {
    const { id } = (await log('bal').expect(201)).body.activity;
    await anna.delete(`/api/activities/${id}`).expect(404);
    await anna.put(`/api/activities/${id}`).send({ note: 'x' }).expect(404);
    await anna.patch(`/api/activities/${id}`).send({ note: 'x' }).expect(404);
  });
});

describe('POST /activities for yesterday', () => {
  const YESTERDAY = { performed_on: '2026-07-01' };
  const tryck = pool('tryck');

  beforeEach(() => setNow('2026-07-02T10:00:00Z')); // the day after Anna joined

  it('logs the exercise that was due then, and moves today on to the next', async () => {
    const { body } = await log('tryck', YESTERDAY).expect(201);
    expect(body.activity).toMatchObject({
      performed_on: '2026-07-01', performed_at: '2026-07-02T10:00:00.000Z', exercise_id: tryck[0].id,
    });
    expect(body.yesterday[0]).toMatchObject({ done: true, exercise: { id: tryck[0].id } });
    expect(body.items[0]).toMatchObject({ done: false, exercise: { id: tryck[1].id } });
    expect(body.done_count).toBe(0);
  });

  it('leaves the rotation alone when today’s is already done', async () => {
    const before = (await log('tryck').expect(201)).body;
    const after = (await log('tryck', YESTERDAY).expect(201)).body;
    expect(after.activity.exercise_id).toBe(before.yesterday[0].exercise.id); // what the card showed
    expect(after.items).toEqual(before.items);
    expect(after.tomorrow).toEqual(before.tomorrow);
  });

  it('mends the streak once yesterday is complete', async () => {
    logDay(t.repo, anna.user.id, '2026-06-30');
    const streak = async () => (await anna.get('/api/stats')).body.stats.current_streak;
    for (const c of CATEGORIES) {
      expect(await streak()).toBe(0);
      await log(c, YESTERDAY).expect(201);
    }
    expect(await streak()).toBe(2);
  });

  it('allows each category once, separately from today', async () => {
    await log('bal', YESTERDAY).expect(201);
    await log('bal', YESTERDAY).expect(409, { error: 'already_done' });
    await log('bal', { performed_on: '2026-07-02' }).expect(201);
    expect(t.repo.dayCounts(anna.user.id)).toEqual(new Map([['2026-07-01', 1], ['2026-07-02', 1]]));
  });

  it('goes by the user’s local day', async () => {
    setNow('2026-07-02T22:30:00Z'); // 00:30 on the 3rd in Stockholm
    await log('bal', YESTERDAY).expect(400, { error: 'invalid_date' });
    await log('bal', { performed_on: '2026-07-02' }).expect(201);
  });

  it.each(['2026-06-30', '2026-07-03', 'yesterday', '', 'toString', 1, ['2026-07-01']])('rejects %j', async (performed_on) => {
    logDay(t.repo, anna.user.id, '2026-06-29');
    await log('bal', { performed_on }).expect(400, { error: 'invalid_date' });
  });

  it('is not open to someone who joined today', async () => {
    const bo = await t.login('bo@example.com');
    await bo.post('/api/activities').send({ category: 'bal', ...YESTERDAY }).expect(400, { error: 'invalid_date' });
  });
});

describe('GET /activities/day/:date', () => {
  it('returns only the caller’s activities for that day, oldest first', async () => {
    logDay(t.repo, anna.user.id, '2026-06-30', 2);
    const bo = await t.login('bo@example.com');
    logDay(t.repo, bo.user.id, '2026-06-30', 4);
    const { body } = await anna.get('/api/activities/day/2026-06-30').expect(200);
    expect(body.activities.map((a: any) => a.exercise_id)).toEqual([pool('tryck')[0].id, pool('bal')[0].id]);
    expect((await anna.get('/api/activities/day/2026-06-29').expect(200)).body).toEqual({ activities: [] });
  });

  it.each(['yesterday', '2026-7-1', '20260701'])('rejects %s', async (date) => {
    await anna.get(`/api/activities/day/${date}`).expect(400, { error: 'invalid_date' });
  });
});

describe('GET /stats', () => {
  it('is all zeros for a new user', async () => {
    const { body } = await anna.get('/api/stats').expect(200);
    expect(body.today).toBe('2026-07-01');
    expect(body.heatmap).toEqual({});
    expect(Object.values(body.stats).every((v) => v === 0)).toBe(true);
  });

  it('derives heatmap, streaks and percentages from the log', async () => {
    logDay(t.repo, anna.user.id, '2026-06-29');
    logDay(t.repo, anna.user.id, '2026-06-30');
    logDay(t.repo, anna.user.id, '2026-07-01', 2);
    const { body } = await anna.get('/api/stats').expect(200);
    expect(body.heatmap).toEqual({ '2026-06-29': 4, '2026-06-30': 4, '2026-07-01': 2 });
    // Week starts Monday 06-29: (1 + 1 + 0.5) / 3
    expect(body.stats).toMatchObject({ current_streak: 2, longest_streak_all_time: 2, pct_week: 83.3, pct_month: 50 });
  });

  it('limits the heatmap to about a year but keeps older streaks in the stats', async () => {
    for (const d of ['2024-01-01', '2024-01-02', '2024-01-03']) logDay(t.repo, anna.user.id, d);
    logDay(t.repo, anna.user.id, '2025-06-26'); // 370 days back: first day included
    logDay(t.repo, anna.user.id, '2025-06-25');
    const { body } = await anna.get('/api/stats').expect(200);
    expect(Object.keys(body.heatmap)).toEqual(['2025-06-26']);
    expect(body.stats.longest_streak_all_time).toBe(3);
  });
});
