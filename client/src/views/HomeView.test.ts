import { flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { store } from '../store';
import { exercise, stats, today, user } from '../testing/fixtures';
import { deferred, fail, mockApi } from '../testing/mock-api';
import { mountView } from '../testing/mount';
import HomeView from './HomeView.vue';

const LOG = 'POST /activities';

async function home(routes: Record<string, unknown> = {}) {
  const api = mockApi({ 'GET /today': today(), 'GET /stats': stats(), ...routes });
  const view = await mountView(HomeView);
  const boxes = () => view.wrapper.findAll<HTMLInputElement>('.today-card input');
  // The browser ticks a clicked box by itself; the row's state only changes with
  // the server's answer.
  const done = () => view.wrapper.findAll('.today-card .exercise-row').map((r) => r.classes('done'));
  return { api, boxes, done, ...view };
}

beforeEach(() => {
  store.user = user();
});

describe('today’s plan', () => {
  it('lists one exercise per category with notes and video, and tomorrow’s', async () => {
    const { wrapper } = await home();
    const rows = wrapper.findAll('.today-card .exercise-row');
    expect(rows.map((r) => [r.find('.cat').text(), r.find('.name').text()])).toEqual([
      ['Push', 'tryck exercise 1'], ['Core', 'bal exercise 1'], ['Legs', 'ben exercise 1'], ['Pull', 'drag exercise 1'],
    ]);
    expect(rows[0].text()).toContain('tryck note 1');
    expect(rows[0].find('a').attributes()).toMatchObject({ href: 'https://video.example/tryck-1', rel: 'noopener' });
    expect(wrapper.findAll('.tomorrow-card .name').map((n) => n.text())[0]).toBe('tryck exercise 2');
    expect(wrapper.find('.tomorrow-card input').attributes('disabled')).toBeDefined();
  });

  it('shows exercise names in the user’s language', async () => {
    store.user = user({ locale: 'sv' });
    expect((await home()).text()).toContain('tryck övning 1');
  });

  it('shows progress: checked, locked rows and a dot per finished exercise', async () => {
    const { wrapper, boxes, done } = await home({ 'GET /today': today(['tryck', 'ben']) });
    expect(boxes().map((b) => b.element.checked)).toEqual([true, false, true, false]);
    expect(done()).toEqual([true, false, true, false]);
    expect(boxes().map((b) => b.element.disabled)).toEqual([true, false, true, false]);
    expect(wrapper.findAll('.dot').map((d) => d.classes('done'))).toEqual([true, true, false, false]);
  });

  it('shows yesterday only when there is one, marking misses', async () => {
    expect((await home()).wrapper.find('.yesterday-card').exists()).toBe(false);
    const { wrapper } = await home({
      'GET /today': today([], {
        yesterday: [
          { category: 'tryck', exercise: exercise('tryck', 3), done: true },
          { category: 'bal', exercise: exercise('bal', 1), done: false },
        ],
      }),
    });
    expect(wrapper.findAll('.yesterday-card .name').map((n) => [n.text(), n.classes('missed')])).toEqual([
      ['tryck exercise 3', false], ['bal exercise 1', true],
    ]);
  });

  it('shows the streak only when there is one', async () => {
    expect((await home()).text()).not.toContain('🔥');
    expect((await home({ 'GET /stats': stats({ current_streak: 1 }) })).text()).toMatch(/🔥 1 day(?!s)/);
    expect((await home({ 'GET /stats': stats({ current_streak: 12 }) })).text()).toContain('🔥 12 days');
  });

  it('reports a failed load', async () => {
    expect((await home({ 'GET /today': fail(500) })).wrapper.find('.error').text()).toContain('Something went wrong');
  });
});

describe('checking off', () => {
  it('logs the category and shows the server’s updated day', async () => {
    const { api, boxes, done, text } = await home({ [LOG]: { activity: {}, ...today(['bal']) } });
    await boxes()[1].setValue(true);
    await flushPromises();
    expect(api.sent(LOG)).toEqual([{ category: 'bal' }]);
    expect(done()).toEqual([false, true, false, false]);
    expect(text()).not.toContain('All four done');
    expect(api.sent('GET /stats')).toHaveLength(1); // streak can't change yet
  });

  it('celebrates the fourth and refreshes the streak', async () => {
    const { api, boxes, wrapper, text } = await home({
      'GET /today': today(['tryck', 'bal', 'ben']),
      [LOG]: { activity: {}, ...today(['tryck', 'bal', 'ben', 'drag']) },
    });
    api.set('GET /stats', stats({ current_streak: 7 }));
    await boxes()[3].setValue(true);
    await flushPromises();
    expect(text()).toContain('All four done');
    expect(text()).toContain('🔥 7 days');
    expect(wrapper.find('.today-card').classes('complete')).toBe(true);
  });

  it('logs once on a double tap, and locks the box while saving', async () => {
    const reply = deferred<object>();
    const { api, wrapper, boxes } = await home({ [LOG]: () => reply.promise });
    // Both events arrive before Vue has re-rendered the box as disabled.
    boxes()[0].element.dispatchEvent(new Event('change'));
    boxes()[0].element.dispatchEvent(new Event('change'));
    await wrapper.vm.$nextTick();
    expect(boxes()[0].element.disabled).toBe(true);
    reply.resolve({ activity: {}, ...today(['tryck']) });
    await flushPromises();
    expect(api.sent(LOG)).toHaveLength(1);
  });

  it('reloads the day after a failure, e.g. when already logged on another device', async () => {
    const { api, wrapper, boxes, done } = await home({ [LOG]: fail(409, 'already_done') });
    api.set('GET /today', today(['tryck', 'ben']));
    await boxes()[0].setValue(true);
    await flushPromises();
    expect(wrapper.find('.error').text()).toContain('Something went wrong');
    expect(done()).toEqual([true, false, true, false]);
    expect(boxes().map((b) => b.element.checked)).toEqual([true, false, true, false]);
  });

  it('unchecks an exercise that could not be logged, so it can be tried again', async () => {
    const { api, boxes } = await home({ [LOG]: fail(500) });
    await boxes()[0].setValue(true);
    await flushPromises();
    expect(boxes()[0].element.checked).toBe(false);
    expect(boxes()[0].element.disabled).toBe(false);
    api.set(LOG, { activity: {}, ...today(['tryck']) });
    await boxes()[0].setValue(true);
    await flushPromises();
    expect(boxes()[0].element.checked).toBe(true);
  });

  it('keeps a logged exercise checked when only the streak refresh fails', async () => {
    const { api, boxes } = await home({
      'GET /today': today(['tryck', 'bal', 'ben']),
      [LOG]: { activity: {}, ...today(['tryck', 'bal', 'ben', 'drag']) },
    });
    api.set('GET /stats', fail(500));
    await boxes()[3].setValue(true);
    await flushPromises();
    expect(boxes()[3].element.checked).toBe(true);
  });

  it('locks every box while one exercise is saving', async () => {
    const reply = deferred<object>();
    const { boxes } = await home({ [LOG]: () => reply.promise });
    await boxes()[0].setValue(true);
    expect(boxes().map((b) => b.element.disabled)).toEqual([true, true, true, true]);
    reply.resolve({ activity: {}, ...today(['tryck']) });
    await flushPromises();
    expect(boxes().map((b) => b.element.disabled)).toEqual([true, false, false, false]);
  });
});
