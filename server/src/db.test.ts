import Database from 'better-sqlite3';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOG } from './catalog.js';
import { openDb } from './db.js';
import { Repo } from './repo.js';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tt-db-'));
  file = join(dir, 'nested', 'app.db');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('openDb', () => {
  it('creates the data directory and database file', () => {
    openDb(file).close();
    expect(existsSync(file)).toBe(true);
  });

  it('enables WAL and foreign key enforcement', () => {
    const db = openDb(file);
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(() => new Repo(db).insertActivity({
      user_id: 'nobody', performed_on: '2026-07-01', performed_at: '2026-07-01T06:00:00.000Z', exercise_id: 'bal-plank', note: null,
    })).toThrow(/FOREIGN KEY/);
    db.close();
  });

  it('keeps user data across reopening', () => {
    const first = openDb(file);
    const user = new Repo(first).createUser('a@example.com', 'UTC', 'en');
    first.close();
    const second = openDb(file);
    expect(new Repo(second).findUserById(user.id)).toEqual(user);
    second.close();
  });

  it('seeds the catalog once and refreshes edited rows on the next start', () => {
    const count = 'SELECT COUNT(*) c FROM exercises';
    const first = openDb(file);
    expect(first.prepare(count).get()).toEqual({ c: CATALOG.length });
    first.prepare("UPDATE exercises SET name_en = 'stale' WHERE id = 'bal-plank'").run();
    first.close();
    const second = openDb(file);
    expect(second.prepare(count).get()).toEqual({ c: CATALOG.length });
    expect(second.prepare("SELECT name_en FROM exercises WHERE id = 'bal-plank'").get()).toEqual({ name_en: 'Plank' });
    second.close();
  });
});

describe('migration from the pass-based model', () => {
  /** A database as the original two-passes-per-day version left it. */
  function createLegacyDb(rows: [id: string, on: string, at: string, exercises: string[], note: string | null][]) {
    openDb(file).close(); // directory and the tables that did not change
    const db = new Database(file);
    db.exec(`
      DROP TABLE activities;
      CREATE TABLE activities (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), performed_on TEXT NOT NULL,
        performed_at TEXT NOT NULL, pass_type TEXT NOT NULL, exercise_ids TEXT NOT NULL, note TEXT
      );
      INSERT INTO users (id, email, created_at) VALUES ('u1', 'a@example.com', '2026-01-01T00:00:00.000Z');
    `);
    const ins = db.prepare('INSERT INTO activities VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const [id, on, at, ids, note] of rows) ins.run(id, 'u1', on, at, 'tryck_bal', JSON.stringify(ids), note);
    db.close();
  }

  it('splits each pass into one row per exercise, keeping date, time and a single note', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    createLegacyDb([
      ['p2', '2026-01-02', '2026-01-02T18:00:00.000Z', ['ben-squat', 'drag-chin-ups'], null],
      ['p1', '2026-01-02', '2026-01-02T06:00:00.000Z', ['tryck-diamond-pushup', 'bal-plank'], 'felt good'],
    ]);
    const db = openDb(file);
    const repo = new Repo(db);
    expect(repo.activitiesOnDay('u1', '2026-01-02')).toEqual([
      { id: 'p1', user_id: 'u1', performed_on: '2026-01-02', performed_at: '2026-01-02T06:00:00.000Z', exercise_id: 'tryck-diamond-pushup', note: 'felt good' },
      { id: 'p1-2', user_id: 'u1', performed_on: '2026-01-02', performed_at: '2026-01-02T06:00:00.000Z', exercise_id: 'bal-plank', note: null },
      { id: 'p2', user_id: 'u1', performed_on: '2026-01-02', performed_at: '2026-01-02T18:00:00.000Z', exercise_id: 'ben-squat', note: null },
      { id: 'p2-2', user_id: 'u1', performed_on: '2026-01-02', performed_at: '2026-01-02T18:00:00.000Z', exercise_id: 'drag-chin-ups', note: null },
    ]);
    // Two old passes = one full day under the new target of four.
    expect(repo.countOnDay('u1', '2026-01-02')).toBe(4);
    db.close();
  });

  it('runs once: reopening a migrated database changes nothing', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    createLegacyDb([['p1', '2026-01-02', '2026-01-02T06:00:00.000Z', ['bal-plank', 'ben-squat'], null]]);
    openDb(file).close();
    expect(log).toHaveBeenCalledWith('migrated 1 pass activities to per-exercise rows');
    log.mockClear();
    const db = openDb(file);
    expect(log).not.toHaveBeenCalled();
    expect(new Repo(db).countOnDay('u1', '2026-01-02')).toBe(2);
    db.close();
  });
});
