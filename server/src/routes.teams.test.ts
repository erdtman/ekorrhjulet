import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { advance, createTestApp, DAY, logDay, MINUTE, setNow, type Client, type TestApp } from './testing/harness.js';

let t: TestApp;
let anna: Client; // owner
let bo: Client; // member
let cia: Client; // outsider
let teamId: string;

const inviteToken = () => t.mails().filter((m) => m.text.includes('/#/join/')).at(-1)!.text.match(/\/#\/join\/([\w-]+)/)![1];

async function invite(email: string, from = anna): Promise<string> {
  await from.post(`/api/teams/${teamId}/invites`).send({ email }).expect(201, { ok: true });
  return inviteToken();
}

beforeEach(async () => {
  setNow('2026-07-01T10:00:00Z');
  t = createTestApp();
  anna = await t.login('anna@example.com', { displayName: 'Anna', locale: 'sv' });
  bo = await t.login('bo@example.com');
  cia = await t.login('cia@example.com', { displayName: 'Cia' });
  teamId = (await anna.post('/api/teams').send({ name: ' Squirrels ' }).expect(201)).body.team.id;
  advance(MINUTE); // distinct join times, so member order is deterministic
  await bo.post(`/api/invites/${await invite('bo@example.com')}/accept`).expect(200, { team_id: teamId });
});

describe('creating and listing teams', () => {
  it('trims the name and makes the creator owner', async () => {
    expect((await anna.get('/api/teams').expect(200)).body.teams).toEqual([
      { id: teamId, name: 'Squirrels', created_at: '2026-07-01T10:00:00.000Z', role: 'owner', member_count: 2 },
    ]);
    expect((await cia.get('/api/teams').expect(200)).body).toEqual({ teams: [] });
  });

  it.each([undefined, '', '   ', 7, 'x'.repeat(61)])('rejects name %j', async (name) => {
    await anna.post('/api/teams').send({ name }).expect(400, { error: 'invalid_name' });
  });

  it('supports several teams per user', async () => {
    await anna.post('/api/teams').send({ name: 'Second' }).expect(201);
    expect((await anna.get('/api/teams')).body.teams).toHaveLength(2);
  });
});

describe('GET /teams/:id', () => {
  it('returns the whole team view', async () => {
    logDay(t.repo, bo.user.id, '2026-07-01');
    const { body } = await anna.get(`/api/teams/${teamId}`).expect(200);
    expect(body).toMatchObject({
      team: { id: teamId, name: 'Squirrels' },
      role: 'owner',
      daily_target: 4,
      full_team_streak: 0,
      pct_week: 50,
      pct_month: 50,
    });
    expect(body.members.map((m: any) => [m.display_name, m.role])).toEqual([['Anna', 'owner'], ['bo', 'member']]);
    expect(body.leaderboard.map((e: any) => [e.display_name, e.current_streak, e.today_count])).toEqual([['bo', 1, 4], ['Anna', 0, 0]]);
    expect(body.heatmap).toHaveLength(371);
    expect(body.heatmap.at(-1)).toEqual({ date: '2026-07-01', active: 2, full: 1, share: 0.5 });
    expect(body.stream).toHaveLength(6); // 4 activities + 2 joins
  });

  it('does not expose member email addresses', async () => {
    const { text } = await bo.get(`/api/teams/${teamId}`).expect(200);
    expect(text).not.toContain('@example.com');
  });
});

describe('access control', () => {
  it('hides the team from outsiders on every route, as if it did not exist', async () => {
    const base = `/api/teams/${teamId}`;
    for (const req of [
      cia.get(base),
      cia.get(`${base}/members/${anna.user.id}/stats`),
      cia.post(`${base}/invites`).send({ email: 'x@example.com' }),
      cia.post(`${base}/leave`),
      cia.delete(`${base}/members/${bo.user.id}`),
      anna.get('/api/teams/does-not-exist'),
    ]) {
      const res = await req;
      expect([res.status, res.body]).toEqual([404, { error: 'not_found' }]);
    }
    expect(t.repo.activeMembers(teamId)).toHaveLength(2);
  });

  it('ends access when a member leaves or is removed', async () => {
    await bo.post(`/api/teams/${teamId}/leave`).expect(200);
    await bo.get(`/api/teams/${teamId}`).expect(404);
    await bo.get(`/api/teams/${teamId}/members/${anna.user.id}/stats`).expect(404);
    // ... and the team loses access to them.
    await anna.get(`/api/teams/${teamId}/members/${bo.user.id}/stats`).expect(404, { error: 'not_found' });
  });
});

describe('GET /teams/:id/members/:userId/stats', () => {
  it('shows a teammate’s stats on their own local day', async () => {
    setNow('2026-07-01T23:00:00Z');
    t.repo.updateUser(bo.user.id, { timezone: 'America/New_York' });
    logDay(t.repo, bo.user.id, '2026-07-01');
    expect((await anna.get('/api/today')).body.today).toBe('2026-07-02');
    const { body } = await anna.get(`/api/teams/${teamId}/members/${bo.user.id}/stats`).expect(200);
    expect(body).toMatchObject({
      user: { id: bo.user.id, display_name: 'bo' },
      today: '2026-07-01',
      heatmap: { '2026-07-01': 4 },
      stats: { current_streak: 1 },
    });
  });

  it('refuses users outside the team', async () => {
    await anna.get(`/api/teams/${teamId}/members/${cia.user.id}/stats`).expect(404, { error: 'not_found' });
  });
});

describe('removing members', () => {
  it('lets the owner remove a member', async () => {
    await anna.delete(`/api/teams/${teamId}/members/${bo.user.id}`).expect(200);
    expect((await bo.get('/api/teams')).body.teams).toEqual([]);
  });

  it('forbids members from removing anyone, and owners from removing themselves', async () => {
    await bo.delete(`/api/teams/${teamId}/members/${anna.user.id}`).expect(403, { error: 'forbidden' });
    await anna.delete(`/api/teams/${teamId}/members/${anna.user.id}`).expect(400, { error: 'owner_cannot_remove_self' });
    expect(t.repo.activeMembers(teamId)).toHaveLength(2);
  });
});

describe('invites', () => {
  it('mails the invitee in the inviter’s language', async () => {
    await invite('new@example.com');
    expect(t.mails().at(-1)).toMatchObject({
      to: 'new@example.com',
      subject: 'Anna har bjudit in dig till laget Squirrels',
    });
  });

  it('validates the address and refuses current members', async () => {
    await anna.post(`/api/teams/${teamId}/invites`).send({ email: 'nope' }).expect(400, { error: 'invalid_email' });
    await anna.post(`/api/teams/${teamId}/invites`).send({ email: 'BO@example.com' }).expect(409, { error: 'already_member' });
  });

  it('lets any member invite, and a former member be invited back', async () => {
    await bo.post(`/api/teams/${teamId}/leave`).expect(200);
    await bo.post(`/api/invites/${await invite('bo@example.com')}/accept`).expect(200);
    await cia.post(`/api/invites/${await invite('cia@example.com', bo)}/accept`).expect(200);
    expect(t.repo.activeMembers(teamId)).toHaveLength(3);
  });

  it('previews a valid invite without a session', async () => {
    const token = await invite('new@example.com');
    await request(t.app).get(`/api/invites/${token}`).expect(200, {
      team_name: 'Squirrels',
      inviter_name: 'Anna',
      email: 'new@example.com',
      valid: true,
      expired: false,
    });
  });

  it('works once', async () => {
    const token = await invite('cia@example.com');
    await cia.post(`/api/invites/${token}/accept`).expect(200);
    expect((await cia.get(`/api/invites/${token}`)).body).toMatchObject({ valid: false, expired: false });
    const dan = await t.login('dan@example.com');
    await dan.post(`/api/invites/${token}/accept`).expect(410, { error: 'already_used' });
    await dan.get(`/api/teams/${teamId}`).expect(404);
  });

  it('expires after 14 days', async () => {
    const token = await invite('cia@example.com');
    advance(14 * DAY + 1);
    const dan = await t.login('dan@example.com');
    expect((await dan.get(`/api/invites/${token}`)).body).toMatchObject({ valid: false, expired: true });
    await dan.post(`/api/invites/${token}/accept`).expect(410, { error: 'expired' });
  });

  it('answers 404 for an unknown token', async () => {
    await request(t.app).get('/api/invites/nope').expect(404, { error: 'not_found' });
    await cia.post('/api/invites/nope/accept').expect(404, { error: 'not_found' });
  });
});
