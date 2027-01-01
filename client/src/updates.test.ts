import { flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { keepUpdated } from './updates';

const reload = vi.fn();
const register = vi.fn();
let update: ReturnType<typeof vi.fn>;
let workers: EventTarget;

function define(target: object, key: string, value: unknown) {
  Object.defineProperty(target, key, { configurable: true, value });
  onTestFinished(() => void delete (target as any)[key]);
}

/** Starts the app on a page that the user has touched or not. */
async function start(userActivation = { hasBeenActive: false }) {
  define(navigator, 'serviceWorker', workers);
  define(navigator, 'userActivation', userActivation);
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:rest(.*)*', component: {} }] });
  await router.push('/');
  await keepUpdated(router);
  return router;
}

const newReleaseTakesOver = () => workers.dispatchEvent(new Event('controllerchange'));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('location', { reload });
  workers = Object.assign(new EventTarget(), { register });
  update = vi.fn(async () => {}); // a new one, since earlier tests' pages keep listening to the document
  register.mockResolvedValue({ update });
});

describe('keepUpdated', () => {
  it('shows a new release at once on an untouched page', async () => {
    const router = await start();
    expect(register).toHaveBeenCalledExactlyOnceWith('/sw.js');
    await router.push('/history');
    expect(reload).not.toHaveBeenCalled();
    newReleaseTakesOver();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('waits until the user moves to another view once the page is in use', async () => {
    const router = await start({ hasBeenActive: true });
    newReleaseTakesOver();
    expect(reload).not.toHaveBeenCalled();
    await router.push('/history');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('assumes that the page is in use when the browser can’t tell', async () => {
    const router = await start();
    define(navigator, 'userActivation', undefined);
    newReleaseTakesOver();
    expect(reload).not.toHaveBeenCalled();
    await router.push('/history');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('looks for a new release when the app comes back from the background', async () => {
    await start();
    define(document, 'visibilityState', 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).not.toHaveBeenCalled();

    define(document, 'visibilityState', 'visible');
    update.mockRejectedValueOnce(new TypeError('offline'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledOnce();
    await flushPromises(); // a rejection that escaped would fail the run
  });

  it('leaves the app alone when service workers are blocked or missing', async () => {
    register.mockRejectedValueOnce(new DOMException('denied', 'SecurityError'));
    await start();
    define(navigator, 'serviceWorker', undefined);
    await keepUpdated(createRouter({ history: createMemoryHistory(), routes: [] }));
    expect(reload).not.toHaveBeenCalled();
  });
});
