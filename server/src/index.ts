import { join } from 'node:path';
import { config } from './config.js';
import { startLog } from './log.js';

/**
 * Starts the log before the rest of the app is loaded, so that it also shows
 * why the app can't start: a missing package, say, or a damaged file.
 *
 * Don't use top-level await in this file. Passenger loads it with require(),
 * which refuses modules that do.
 */
startLog(join(config.dataDir, 'logs'), config.release);
void import('./main.js');
