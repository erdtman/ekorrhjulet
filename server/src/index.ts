import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sessionMiddleware } from './auth.js';
import { config } from './config.js';
import { openDb } from './db.js';
import { initPush } from './push.js';
import { Repo } from './repo.js';
import { createRouter } from './routes.js';
import { startScheduler } from './scheduler.js';

const db = openDb(join(config.dataDir, 'app.db'));
const repo = new Repo(db);
initPush();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));
app.use(sessionMiddleware(repo));
app.use('/api', createRouter(repo));

// In production the server also serves the built client (SPA).
const here = dirname(fileURLToPath(import.meta.url)); // server/src or server/dist
const clientDist = join(here, '..', '..', 'client', 'dist');
if (existsSync(clientDist)) {
  // dotfiles: /.well-known/assetlinks.json links the Android app to this site.
  app.use(express.static(clientDist, { dotfiles: 'allow' }));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(join(clientDist, 'index.html')));
}

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: 'internal' });
});

app.listen(config.port, () => {
  console.log(`API listening on http://localhost:${config.port}`);
});

startScheduler(repo);
