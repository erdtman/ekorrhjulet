import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { CATALOG } from './catalog.js';

export type DB = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT,
  timezone TEXT NOT NULL DEFAULT 'Europe/Stockholm',
  locale TEXT NOT NULL DEFAULT 'sv',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  device TEXT,
  created_at TEXT NOT NULL,
  last_active_at TEXT NOT NULL,
  idle_expires_at TEXT NOT NULL,
  absolute_expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS otp_codes (
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_otp_email ON otp_codes(email);

CREATE TABLE IF NOT EXISTS exercises (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  pool_order INTEGER NOT NULL,
  name_sv TEXT NOT NULL,
  name_en TEXT NOT NULL,
  video_url TEXT NOT NULL,
  notes_sv TEXT NOT NULL DEFAULT '',
  notes_en TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS activities (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  performed_on TEXT NOT NULL,
  performed_at TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_activities_user ON activities(user_id, performed_at);
CREATE INDEX IF NOT EXISTS idx_activities_user_day ON activities(user_id, performed_on);

CREATE TABLE IF NOT EXISTS user_exercise_exclusions (
  user_id TEXT NOT NULL REFERENCES users(id),
  exercise_id TEXT NOT NULL,
  PRIMARY KEY (user_id, exercise_id)
);

CREATE TABLE IF NOT EXISTS reminders (
  user_id TEXT NOT NULL REFERENCES users(id),
  slot INTEGER NOT NULL,
  local_time TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_sent_on TEXT,
  PRIMARY KEY (user_id, slot)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE,
  keys_json TEXT NOT NULL,
  device TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS team_memberships (
  team_id TEXT NOT NULL REFERENCES teams(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TEXT NOT NULL,
  left_at TEXT,
  PRIMARY KEY (team_id, user_id)
);

CREATE TABLE IF NOT EXISTS team_invites (
  id TEXT PRIMARY KEY,
  team_id TEXT NOT NULL REFERENCES teams(id),
  email TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  invited_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_at TEXT
);
`;

export function openDb(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migratePassActivities(db);
  db.exec(SCHEMA);
  seedCatalog(db);
  return db;
}

/**
 * Migration from the original pass-based model (one row per pass with a
 * pass_type and a JSON array of two exercise_ids) to one row per exercise.
 * Each old pass row becomes one row per exercise it contained.
 */
function migratePassActivities(db: DB) {
  const table = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'activities'`)
    .get();
  if (!table) return;
  const cols = db.prepare('PRAGMA table_info(activities)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'pass_type')) return;

  const old = db
    .prepare('SELECT * FROM activities ORDER BY performed_at, rowid')
    .all() as { id: string; user_id: string; performed_on: string; performed_at: string; exercise_ids: string; note: string | null }[];
  db.exec('DROP TABLE activities'); // recreated by SCHEMA-shaped DDL below
  db.exec(`
    CREATE TABLE activities (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      performed_on TEXT NOT NULL,
      performed_at TEXT NOT NULL,
      exercise_id TEXT NOT NULL,
      note TEXT
    );
  `);
  const ins = db.prepare(
    'INSERT INTO activities (id, user_id, performed_on, performed_at, exercise_id, note) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const tx = db.transaction(() => {
    for (const row of old) {
      const ids: string[] = JSON.parse(row.exercise_ids);
      ids.forEach((exerciseId, i) => {
        ins.run(i === 0 ? row.id : `${row.id}-${i + 1}`, row.user_id, row.performed_on, row.performed_at, exerciseId, i === 0 ? row.note : null);
      });
    }
  });
  tx();
  console.log(`migrated ${old.length} pass activities to per-exercise rows`);
}

function seedCatalog(db: DB) {
  const upsert = db.prepare(`
    INSERT INTO exercises (id, category, pool_order, name_sv, name_en, video_url, notes_sv, notes_en)
    VALUES (@id, @category, @pool_order, @name_sv, @name_en, @video_url, @notes_sv, @notes_en)
    ON CONFLICT(id) DO UPDATE SET
      category = excluded.category,
      pool_order = excluded.pool_order,
      name_sv = excluded.name_sv,
      name_en = excluded.name_en,
      video_url = excluded.video_url,
      notes_sv = excluded.notes_sv,
      notes_en = excluded.notes_en
  `);
  const tx = db.transaction(() => {
    for (const e of CATALOG) upsert.run(e);
  });
  tx();
}
