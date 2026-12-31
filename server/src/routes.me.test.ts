import { beforeEach, describe, expect, it } from 'vitest';
import { CATALOG, pool } from './catalog.js';
import { createTestApp, setNow, type Client, type TestApp } from './testing/harness.js';

let t: TestApp;
let anna: Client;

beforeEach(async () => {
  setNow('2026-07-01T10:00:00Z');
  t = createTestApp();
  anna = await t.login('anna@example.com');
});

describe('PUT /me', () => {
  it('onboards by setting a trimmed name, and persists', async () => {
    const res = await anna.put('/api/me').send({ display_name: '  Anna  ', timezone: 'America/New_York', locale: 'sv' }).expect(200);
    expect(res.body.user).toMatchObject({ display_name: 'Anna', timezone: 'America/New_York', locale: 'sv', onboarded: true });
    expect((await anna.get('/api/me')).body).toEqual(res.body);
  });

  it('allows partial updates', async () => {
    await anna.put('/api/me').send({ display_name: 'Anna' }).expect(200);
    const res = await anna.put('/api/me').send({ locale: 'sv' }).expect(200);
    expect(res.body.user).toMatchObject({ display_name: 'Anna', timezone: 'Europe/Stockholm', locale: 'sv' });
  });

  it('cannot change the email or id', async () => {
    const res = await anna.put('/api/me').send({ email: 'evil@example.com', id: 'x' }).expect(200);
    expect(res.body.user).toMatchObject({ email: 'anna@example.com', id: anna.user.id });
  });

  it.each([
    [{ display_name: '' }, 'invalid_display_name'],
    [{ display_name: '   ' }, 'invalid_display_name'],
    [{ display_name: 'x'.repeat(61) }, 'invalid_display_name'],
    [{ display_name: 5 }, 'invalid_display_name'],
    [{ timezone: 'Mars/Olympus' }, 'invalid_timezone'],
    [{ timezone: 1 }, 'invalid_timezone'],
    [{ locale: 'de' }, 'invalid_locale'],
    [{ locale: null }, 'invalid_locale'],
  ])('rejects %j', async (body, error) => {
    await anna.put('/api/me').send(body).expect(400, { error });
  });

  it('applies nothing when any field is invalid', async () => {
    await anna.put('/api/me').send({ display_name: 'Anna', locale: 'de' }).expect(400);
    expect((await anna.get('/api/me')).body.user.display_name).toBeNull();
  });
});

describe('PUT /me/reminders', () => {
  const put = (reminders: unknown) => anna.put('/api/me/reminders').send({ reminders });

  it('saves both slots without exposing internals', async () => {
    const reminders = [
      { slot: 1, local_time: '00:00', enabled: true },
      { slot: 2, local_time: '23:59', enabled: false },
    ];
    expect((await put(reminders).expect(200)).body.user.reminders).toEqual(reminders);
  });

  it('leaves the other slot alone when updating one', async () => {
    await put([{ slot: 1, local_time: '07:00', enabled: true }, { slot: 2, local_time: '19:00', enabled: true }]);
    const res = await put([{ slot: 2, local_time: '20:30', enabled: true }]).expect(200);
    expect(res.body.user.reminders.map((r: any) => r.local_time)).toEqual(['07:00', '20:30']);
  });

  it.each([
    [undefined],
    ['07:00'],
    [[{ slot: 3, local_time: '07:00', enabled: true }]],
    [[{ slot: 1, local_time: '24:00', enabled: true }]],
    [[{ slot: 1, local_time: '7:00', enabled: true }]],
    [[{ slot: 1, local_time: '07:60', enabled: true }]],
    [[{ slot: 1, local_time: '07:00', enabled: 'yes' }]],
    [Array.from({ length: 3 }, () => ({ slot: 1, local_time: '07:00', enabled: true }))],
  ])('rejects %j', async (reminders) => {
    await put(reminders).expect(400, { error: 'invalid_reminders' });
  });

  it('saves nothing when one of the reminders is invalid', async () => {
    await put([{ slot: 1, local_time: '07:00', enabled: true }, { slot: 2, local_time: 'x', enabled: true }]).expect(400);
    expect((await anna.get('/api/me')).body.user.reminders).toEqual([]);
  });
});

describe('PUT /me/exercises', () => {
  const put = (excluded_exercise_ids: unknown) => anna.put('/api/me/exercises').send({ excluded_exercise_ids });

  it('stores exclusions, dropping unknown ids and duplicates', async () => {
    const res = await put(['bal-plank', 'bal-plank', 'nonsense']).expect(200);
    expect(res.body.user.excluded_exercise_ids).toEqual(['bal-plank']);
  });

  it('can be cleared', async () => {
    await put(['bal-plank']).expect(200);
    expect((await put([]).expect(200)).body.user.excluded_exercise_ids).toEqual([]);
  });

  it('requires one remaining exercise in every category', async () => {
    const ids = pool('drag').map((e) => e.id);
    await put(ids).expect(400, { error: 'min_one_per_category' });
    await put(ids.slice(1)).expect(200);
  });

  it.each([[undefined], ['bal-plank'], [[1]], [[null]]])('rejects %j', async (ids) => {
    await put(ids).expect(400, { error: 'invalid_exercises' });
  });

  it('changes today’s plan immediately', async () => {
    await put([pool('ben')[0].id]);
    const { body } = await anna.get('/api/today').expect(200);
    expect(body.items[2].exercise.id).toBe(pool('ben')[1].id);
  });
});

describe('GET /catalog', () => {
  it('returns the full catalog', async () => {
    expect((await anna.get('/api/catalog').expect(200)).body).toEqual({ exercises: CATALOG });
  });
});

describe('push subscriptions', () => {
  const subscription = { endpoint: 'https://push.example/1', keys: { p256dh: 'k', auth: 'a' } };

  it('serves the VAPID key', async () => {
    expect((await anna.get('/api/push/public-key').expect(200)).body).toHaveProperty('key');
  });

  it('subscribes and unsubscribes the calling user', async () => {
    await anna.post('/api/push/subscribe').send({ subscription, device: 'x'.repeat(300) }).expect(200);
    expect(t.repo.pushSubscriptions(anna.user.id)).toEqual([
      { endpoint: subscription.endpoint, keys_json: JSON.stringify(subscription.keys) },
    ]);
    expect(t.db.prepare('SELECT length(device) n FROM push_subscriptions').get()).toEqual({ n: 200 });
    await anna.post('/api/push/unsubscribe').send({ endpoint: subscription.endpoint }).expect(200);
    expect(t.repo.pushSubscriptions(anna.user.id)).toEqual([]);
  });

  it.each([{}, { subscription: {} }, { subscription: { endpoint: 1, keys: {} } }, { subscription: { endpoint: 'x' } }])(
    'rejects subscription %j',
    async (body) => {
      await anna.post('/api/push/subscribe').send(body).expect(400, { error: 'invalid_subscription' });
    },
  );

  it('rejects an unsubscribe without endpoint', async () => {
    await anna.post('/api/push/unsubscribe').send({}).expect(400, { error: 'invalid_endpoint' });
  });

  it("cannot unsubscribe another user's device", async () => {
    await anna.post('/api/push/subscribe').send({ subscription }).expect(200);
    const mallory = await t.login('mallory@example.com');
    await mallory.post('/api/push/unsubscribe').send({ endpoint: subscription.endpoint }).expect(200);
    expect(t.repo.pushSubscriptions(anna.user.id)).toHaveLength(1);
  });
});
