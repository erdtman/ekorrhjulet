import { describe, expect, it, vi } from 'vitest';
import { api, ApiError } from './api';
import { fail, mockApi, offline } from './testing/mock-api';

describe('requests', () => {
  it('sends JSON with same-origin credentials under /api', async () => {
    const fetch = vi.fn(async () => new Response('{"ok":true}'));
    vi.stubGlobal('fetch', fetch);
    await api.requestOtp('a@example.com', 'sv');
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email":"a@example.com","locale":"sv"}',
      credentials: 'same-origin',
    });
  });

  it('omits body and content type when there is nothing to send', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    await api.me();
    expect(fetch.mock.calls[0][1]).toEqual({
      method: 'GET', headers: undefined, body: undefined, credentials: 'same-origin',
    });
  });

  it('returns the parsed response', async () => {
    mockApi({ 'GET /teams': { teams: [{ id: 't1' }] } });
    expect(await api.teams()).toEqual({ teams: [{ id: 't1' }] });
  });
});

describe('errors', () => {
  it('throws ApiError with status and the server’s error code', async () => {
    mockApi({ 'POST /activities': fail(409, 'already_done') });
    const err = await api.logActivity('bal').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: 'already_done', message: 'already_done' });
  });

  it.each([['<html>502 Bad Gateway</html>'], ['{}'], ['']])('uses "unknown" for a body without a code (%j)', async (body) => {
    vi.stubGlobal('fetch', async () => new Response(body, { status: 502 }));
    await expect(api.me()).rejects.toMatchObject({ status: 502, code: 'unknown' });
  });

  it('lets network failures through as-is, distinguishable from ApiError', async () => {
    mockApi({ 'GET /me': offline });
    const err = await api.me().catch((e) => e);
    expect(err).toBeInstanceOf(TypeError);
    expect(err).not.toBeInstanceOf(ApiError);
  });
});
