import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from './catalog.js';
import { sendPushToUser } from './push.js';
import type { Repo } from './repo.js';
import { reminderText, runReminderTick, startScheduler } from './scheduler.js';
import { logDay, memoryRepo, MINUTE } from './testing/harness.js';
import type { User } from './types.js';

vi.mock('./push.js', () => ({ sendPushToUser: vi.fn(async () => {}) }));
const push = vi.mocked(sendPushToUser);

let repo: Repo;
let anna: User; // Europe/Stockholm, UTC+2 in July

beforeEach(() => {
  push.mockReset().mockResolvedValue();
  ({ repo } = memoryRepo());
  anna = repo.createUser('anna@example.com', 'Europe/Stockholm', 'en');
  repo.upsertReminder(anna.id, 1, '07:00', true);
});

const tick = (iso: string) => runReminderTick(repo, new Date(iso));

describe('reminderText', () => {
  it('names every exercise when nothing is done', () => {
    expect(reminderText(repo, anna.id, 'en', '2026-07-01')).toEqual({
      title: '4 exercises left today',
      body: 'Diamond push-up · Plank · Squats · Chin-ups',
    });
  });

  it('names only what remains, in the user’s language', () => {
    logDay(repo, anna.id, '2026-07-01', 2); // push + core done
    expect(reminderText(repo, anna.id, 'sv-SE', '2026-07-01')).toEqual({
      title: '2 övningar kvar idag',
      body: `${pool('ben')[0].name_sv} · ${pool('drag')[0].name_sv}`,
    });
  });

  it('follows the rotation and the user’s exclusions', () => {
    logDay(repo, anna.id, '2026-06-30'); // advances every pool by one
    repo.setExclusions(anna.id, [pool('tryck')[1].id]);
    expect(reminderText(repo, anna.id, 'en', '2026-07-01').body.split(' · ')).toEqual([
      pool('tryck')[2].name_en, pool('bal')[1].name_en, pool('ben')[1].name_en, pool('drag')[1].name_en,
    ]);
  });
});

describe('runReminderTick', () => {
  it('fires at the slot time in the user’s timezone, not before', async () => {
    await tick('2026-07-01T04:59:00Z'); // 06:59 local
    expect(push).not.toHaveBeenCalled();
    await tick('2026-07-01T05:00:00Z'); // 07:00 local
    expect(push).toHaveBeenCalledExactlyOnceWith(repo, anna.id, {
      title: '4 exercises left today',
      body: expect.any(String),
      url: '/',
    });
  });

  it('fires at most once per local day, then again the next day', async () => {
    await tick('2026-07-01T05:00:00Z');
    await tick('2026-07-01T05:01:00Z');
    await tick('2026-07-01T21:59:00Z'); // 23:59 local, same day
    expect(push).toHaveBeenCalledTimes(1);
    await tick('2026-07-01T22:00:00Z'); // 00:00 local, new day but before 07:00
    expect(push).toHaveBeenCalledTimes(1);
    await tick('2026-07-02T05:00:00Z');
    expect(push).toHaveBeenCalledTimes(2);
  });

  it('catches up if the server was down at the slot time', async () => {
    await tick('2026-07-01T09:30:00Z');
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('keeps firing at local 07:00 across a daylight saving change', async () => {
    await tick('2026-03-28T06:00:00Z'); // 07:00 CET
    await tick('2026-03-29T04:59:00Z'); // 06:59 CEST
    expect(push).toHaveBeenCalledTimes(1);
    await tick('2026-03-29T05:00:00Z'); // 07:00 CEST
    expect(push).toHaveBeenCalledTimes(2);
  });

  it('is suppressed once all four exercises are done', async () => {
    logDay(repo, anna.id, '2026-07-01');
    await tick('2026-07-01T17:00:00Z');
    expect(push).not.toHaveBeenCalled();
  });

  it('still fires with three of four done', async () => {
    logDay(repo, anna.id, '2026-07-01', 3);
    await tick('2026-07-01T17:00:00Z');
    expect(push).toHaveBeenCalledExactlyOnceWith(repo, anna.id, expect.objectContaining({
      title: expect.stringMatching(/^1 /),
      body: 'Chin-ups',
    }));
  });

  it('skips disabled reminders', async () => {
    repo.upsertReminder(anna.id, 1, '07:00', false);
    await tick('2026-07-01T17:00:00Z');
    expect(push).not.toHaveBeenCalled();
  });

  it('handles the two slots independently', async () => {
    repo.upsertReminder(anna.id, 2, '19:00', true);
    await tick('2026-07-01T05:00:00Z');
    expect(push).toHaveBeenCalledTimes(1);
    await tick('2026-07-01T17:00:00Z');
    expect(push).toHaveBeenCalledTimes(2);
    expect(repo.getReminders(anna.id).map((r) => r.last_sent_on)).toEqual(['2026-07-01', '2026-07-01']);
  });

  it('evaluates each user in their own timezone', async () => {
    const bo = repo.createUser('bo@example.com', 'America/New_York', 'en'); // UTC-4
    repo.upsertReminder(bo.id, 1, '07:00', true);
    await tick('2026-07-01T05:00:00Z'); // 07:00 Stockholm, 01:00 New York
    expect(push.mock.calls.map(([, userId]) => userId)).toEqual([anna.id]);
    await tick('2026-07-01T11:00:00Z');
    expect(push.mock.calls.map(([, userId]) => userId)).toEqual([anna.id, bo.id]);
  });

  it('does not let one failing user stop the others', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bo = repo.createUser('bo@example.com', 'Europe/Stockholm', 'en');
    repo.upsertReminder(bo.id, 1, '07:00', true);
    push.mockRejectedValueOnce(new Error('boom'));
    await tick('2026-07-01T05:00:00Z');
    expect(push).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledOnce();
  });
});

describe('startScheduler', () => {
  it('ticks every minute and purges expired sessions', async () => {
    vi.useFakeTimers({ now: new Date('2026-07-01T04:58:30Z') }); // 06:58:30 local
    repo.createSession('expired', anna.id, null, 1000, 1000);
    const timer = startScheduler(repo);
    await vi.advanceTimersByTimeAsync(MINUTE); // 06:59:30
    expect(push).not.toHaveBeenCalled();
    expect(repo.findSession('expired')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(MINUTE); // 07:00:30
    expect(push).toHaveBeenCalledTimes(1);
    clearInterval(timer);
  });
});
