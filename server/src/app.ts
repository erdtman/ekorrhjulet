import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { sessionMiddleware } from './auth.js';
import { requestLog } from './log.js';
import type { Repo } from './repo.js';
import { createRouter } from './routes.js';

export interface AppOptions {
  /** Built client to serve as an SPA; skipped when the directory doesn't exist. */
  clientDist?: string;
}

/** The complete HTTP app, without side effects (no listening, no scheduler). */
export function createApp(repo: Repo, { clientDist }: AppOptions = {}): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', requestLog); // first, to log refused requests too
  app.use(express.json({ limit: '64kb' }));
  app.use(sessionMiddleware(repo));
  app.use('/api', createRouter(repo));

  // In production the server also serves the built client (SPA).
  if (clientDist && existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(join(clientDist, 'index.html')));
  }

  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    delete err?.body; // what the user sent, which a JSON syntax error carries along
    console.error(err);
    res.status(500).json({ error: 'internal' });
  });

  return app;
}
