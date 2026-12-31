import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const serverRoot = fileURLToPath(new URL('../..', import.meta.url));

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as { port: number };
  probe.close();
  await once(probe, 'close');
  return port;
}

function run(script: string, args: string[], env: Record<string, string>): { child: ChildProcess; output: () => string } {
  let output = '';
  const child = spawn(process.execPath, ['--import', 'tsx', script, ...args], {
    cwd: serverRoot,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
  });
  child.stdout!.on('data', (d) => (output += d));
  child.stderr!.on('data', (d) => (output += d));
  return { child, output: () => output };
}

export interface ServerProcess {
  url: string;
  output: () => string;
  /** Resolves once the process is gone; safe to call twice. */
  stop: () => Promise<void>;
}

/** Boots a real entry point in its own process; pass dist/index.js to run the production build. */
export async function startServer(env: Record<string, string>, entry = 'src/index.ts'): Promise<ServerProcess> {
  const port = await freePort();
  const { child, output } = run(entry, [], { PORT: String(port), ...env });
  const exited = once(child, 'exit');
  const deadline = Date.now() + 15_000;
  while (!output().includes('API listening')) {
    if (child.exitCode !== null || Date.now() > deadline) {
      child.kill();
      throw new Error(`server did not start:\n${output()}`);
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  return {
    url: `http://127.0.0.1:${port}`,
    output,
    async stop() {
      child.kill();
      await exited;
    },
  };
}

/** Runs a script to completion and returns its exit code and output. */
export async function runScript(script: string, args: string[], env: Record<string, string>) {
  const { child, output } = run(script, args, env);
  const [code] = await once(child, 'exit');
  return { code: code as number | null, output: output() };
}
