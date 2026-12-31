import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { config } from './config.js';
import { openDb } from './db.js';
import { initPush } from './push.js';
import { Repo } from './repo.js';
import { startScheduler } from './scheduler.js';

const db = openDb(join(config.dataDir, 'app.db'));
const repo = new Repo(db);
initPush();

const here = dirname(fileURLToPath(import.meta.url)); // server/src or server/dist
const app = createApp(repo, { clientDist: join(here, '..', '..', 'client', 'dist') });

app.listen(config.port, () => {
  console.log(`API listening on http://localhost:${config.port}`);
});

startScheduler(repo);
