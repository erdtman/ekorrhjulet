import { vi } from 'vitest';

export interface Call {
  route: string;
  body: any;
}

class Failure {
  constructor(
    public status: number,
    public error?: string,
  ) {}
}

/** An error response from the server, e.g. fail(409, 'already_done'). */
export const fail = (status: number, error?: string) => new Failure(status, error);
/** The request never reaches the server. */
export const offline = () => {
  throw new TypeError('Failed to fetch');
};

export const unexpectedRequests: string[] = [];

/**
 * Replaces fetch with a table of "METHOD /path" (without the /api prefix) to a
 * response body, or a function of the request body returning (a promise of) one.
 */
export function mockApi(routes: Record<string, unknown>) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const route = `${init.method ?? 'GET'} ${url.replace(/^\/api/, '')}`;
    const body = init.body === undefined ? undefined : JSON.parse(init.body as string);
    calls.push({ route, body });
    if (!(route in routes)) {
      unexpectedRequests.push(route);
      return new Response('{}', { status: 599 });
    }
    const handler = routes[route];
    const result = typeof handler === 'function' ? await handler(body) : handler;
    if (result instanceof Failure) {
      return new Response(JSON.stringify({ error: result.error }), { status: result.status });
    }
    return new Response(JSON.stringify(result), { status: 200 });
  });
  return {
    calls,
    /** Bodies sent to one route, in order. */
    sent: (route: string) => calls.filter((c) => c.route === route).map((c) => c.body),
    set: (route: string, response: unknown) => void (routes[route] = response),
  };
}

/** A response the test releases by hand, to observe in-flight states. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
