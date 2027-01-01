import { beforeEach, describe, expect, it } from 'vitest';
import type { DB } from './db.js';
import type { Repo } from './repo.js';
import { fullTeamStreak, teamHeatmap, teamLeaderboard, teamPercentage, teamStream } from './teamstats.js';
import { logDay, memoryRepo } from './testing/harness.js';
import { addDays } from './time.js';
import type { Team, User } from './types.js';

let db: DB;
let repo: Repo;
let team: Team;
let anna: User;
let bo: User;

const TODAY = '2026-07-10';

function setJoined(user: User, iso: string) {
  db.prepare('UPDATE team_memberships SET joined_at = ? WHERE user_id = ?').run(iso, user.id);
}

/** Logs `count` exercises on every day in [from, to]. */
function logRange(user: User, from: string, to: string, count = 4) {
  let step = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) logDay(repo, user.id, d, count, step++);
}

beforeEach(() => {
  ({ db, repo } = memoryRepo());
  anna = repo.createUser('anna@example.com', 'UTC', 'en');
  bo = repo.createUser('bo@example.com', 'UTC', 'en');
  repo.updateUser(anna.id, { display_name: 'Anna' });
  team = repo.createTeam('Squirrels', anna.id);
  repo.addOrRejoinMember(team.id, bo.id);
  setJoined(anna, '2026-07-01T08:00:00.000Z');
  setJoined(bo, '2026-07-05T08:00:00.000Z');
});

describe('teamHeatmap', () => {
  it('shades by the share of members, active that day, who completed it', () => {
    logRange(anna, '2026-07-01', '2026-07-06');
    logRange(bo, '2026-07-06', '2026-07-06');
    logRange(bo, '2026-07-07', '2026-07-07', 3); // partial doesn't count
    const cells = teamHeatmap(repo, team.id, '2026-06-30', '2026-07-07');
    expect(cells.map((c) => [c.date.slice(8), c.active, c.full, c.share])).toEqual([
      ['30', 0, 0, 0], // before anyone joined: no division by zero
      ['01', 1, 1, 1],
      ['02', 1, 1, 1],
      ['03', 1, 1, 1],
      ['04', 1, 1, 1],
      ['05', 2, 1, 0.5], // Bo joins
      ['06', 2, 2, 1],
      ['07', 2, 0, 0],
    ]);
  });

  it('drops a leaver from the denominators', () => {
    logRange(anna, '2026-07-06', '2026-07-06');
    repo.leaveTeam(team.id, bo.id);
    expect(teamHeatmap(repo, team.id, '2026-07-06', '2026-07-06')[0]).toMatchObject({ active: 1, full: 1, share: 1 });
  });
});

describe('teamLeaderboard', () => {
  it('ranks by streak, then by exercises done today', () => {
    const cia = repo.createUser('cia@example.com', 'UTC', 'en');
    repo.addOrRejoinMember(team.id, cia.id);
    setJoined(cia, '2026-07-01T08:00:00.000Z');
    logRange(bo, '2026-07-08', '2026-07-09');
    logDay(repo, cia.id, TODAY, 2, 1);
    expect(teamLeaderboard(repo, team.id, TODAY).map((e) => [e.display_name, e.current_streak, e.today_count])).toEqual([
      ['bo', 2, 0], // no display name yet: falls back to the email's local part
      ['cia', 0, 2],
      ['Anna', 0, 0],
    ]);
  });

  it('counts streaks from the join date, not before', () => {
    logRange(bo, '2026-06-20', TODAY);
    expect(teamLeaderboard(repo, team.id, TODAY).find((e) => e.user_id === bo.id)?.current_streak).toBe(6);
  });
});

describe('fullTeamStreak', () => {
  it('counts days when everyone who had joined finished', () => {
    logRange(anna, '2026-07-01', TODAY);
    logRange(bo, '2026-07-05', TODAY);
    expect(fullTeamStreak(repo, team.id, TODAY)).toBe(10); // Anna alone until 07-05
  });

  it('is broken by a single member’s miss', () => {
    logRange(anna, '2026-07-01', TODAY);
    logRange(bo, '2026-07-05', '2026-07-07');
    logRange(bo, '2026-07-09', TODAY);
    expect(fullTeamStreak(repo, team.id, TODAY)).toBe(2);
  });

  it('does not break while today is in progress', () => {
    logRange(anna, '2026-07-08', TODAY);
    logRange(bo, '2026-07-08', '2026-07-09');
    expect(fullTeamStreak(repo, team.id, TODAY)).toBe(2);
  });

  it('is zero without activity, or with no active members', () => {
    expect(fullTeamStreak(repo, team.id, TODAY)).toBe(0);
    repo.leaveTeam(team.id, anna.id);
    repo.leaveTeam(team.id, bo.id);
    expect(fullTeamStreak(repo, team.id, TODAY)).toBe(0);
  });
});

describe('teamPercentage', () => {
  it('averages day credit over each member’s own membership days', () => {
    logRange(anna, '2026-07-01', TODAY); // 10 of 10 days
    logRange(bo, '2026-07-05', '2026-07-07', 2); // 3 half days of 6
    // (10 + 1.5) / 16
    expect(teamPercentage(repo, team.id, '2026-07-01', TODAY)).toBe(71.9);
  });

  it('ignores activity before joining and is zero when nobody had joined', () => {
    logRange(bo, '2026-07-01', '2026-07-04');
    expect(teamPercentage(repo, team.id, '2026-07-01', TODAY)).toBe(0);
    expect(teamPercentage(repo, team.id, '2026-06-01', '2026-06-30')).toBe(0);
  });
});

describe('teamStream', () => {
  it('lists joins and activities newest first, badging the exercise that completed the day', () => {
    logDay(repo, bo.id, '2026-07-06');
    const stream = teamStream(repo, team.id);
    expect(stream.map((i) => [i.type, i.display_name, i.at.slice(5, 16), i.completed_day])).toEqual([
      ['activity', 'bo', '07-06T09:00', true],
      ['activity', 'bo', '07-06T08:00', false],
      ['activity', 'bo', '07-06T07:00', false],
      ['activity', 'bo', '07-06T06:00', false],
      ['join', 'bo', '07-05T08:00', undefined],
      ['join', 'Anna', '07-01T08:00', undefined],
    ]);
  });

  it('badges an exercise logged the day after for completing the day it belongs to', () => {
    logDay(repo, bo.id, '2026-07-06', 3);
    logDay(repo, bo.id, '2026-07-07', 1);
    repo.insertActivity({
      user_id: bo.id, performed_on: '2026-07-06', performed_at: '2026-07-07T07:00:00.000Z', exercise_id: 'drag-x', note: null,
    });
    const logged = teamStream(repo, team.id).filter((i) => i.type === 'activity');
    expect(logged.map((i) => [i.at.slice(5, 13), i.completed_day]).slice(0, 2)).toEqual([['07-07T07', true], ['07-07T06', false]]);
  });

  it('marks streak milestones only on the day they are reached', () => {
    logRange(anna, '2026-07-01', '2026-07-08');
    const milestones = teamStream(repo, team.id, 50).filter((i) => i.milestone_streak);
    expect(milestones.map((i) => [i.at.slice(0, 10), i.milestone_streak])).toEqual([
      ['2026-07-07', 7],
      ['2026-07-03', 3],
    ]);
  });

  it('returns only the latest items across the team, 10 unless told otherwise', () => {
    logRange(anna, '2026-07-01', TODAY);
    logRange(bo, '2026-07-05', TODAY);
    const all = teamStream(repo, team.id, 1000);
    expect(all).toHaveLength(66); // 40 + 24 activities + 2 joins
    expect(teamStream(repo, team.id)).toEqual(all.slice(0, 10));
    expect(teamStream(repo, team.id, 5)).toEqual(all.slice(0, 5));
  });

  it('leaves out members who left', () => {
    logDay(repo, bo.id, '2026-07-06');
    repo.leaveTeam(team.id, bo.id);
    expect(teamStream(repo, team.id).map((i) => i.display_name)).toEqual(['Anna']);
  });
});
