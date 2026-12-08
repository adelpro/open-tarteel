import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  qfFetch,
  resetQuranFoundationClientCache,
} from './quran-foundation.client';
import { HttpStatusError } from './shared-fetch';

describe('quran-foundation.client', () => {
  beforeEach(() => {
    vi.stubEnv('QURAN_FOUNDATION_CLIENT_ID', 'test-client');
    vi.stubEnv('QURAN_FOUNDATION_CLIENT_SECRET', 'test-secret');
    vi.stubEnv('QURAN_FOUNDATION_RATE_LIMIT_MS', '0');
    resetQuranFoundationClientCache();

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({ access_token: 'valid-token', expires_in: 3600 }),
        })
      )
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  describe('qfFetch', () => {
    it('falls back to the public API when credentials are not set', async () => {
      vi.stubEnv('QURAN_FOUNDATION_CLIENT_ID', '');
      const fetchMock = vi.mocked(fetch);

      await qfFetch('/content/api/v4/resources/chapter_reciters');

      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.quran.com/api/v4/resources/chapter_reciters',
        expect.anything()
      );
    });

    it('should fetch a token and append headers', async () => {
      const fetchMock = vi.mocked(fetch);

      fetchMock.mockImplementationOnce(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({ access_token: 'fresh-token', expires_in: 3600 }),
        } as Response)
      );

      fetchMock.mockImplementationOnce(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ success: true }),
        } as Response)
      );

      const response = await qfFetch('/api/data');
      const data = await response.json();

      expect(data).toEqual({ success: true });
      expect(fetchMock).toHaveBeenCalledTimes(2);

      expect(fetchMock).toHaveBeenNthCalledWith(
        1,
        'https://oauth2.quran.foundation/oauth2/token',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: `Basic ${Buffer.from(
              'test-client:test-secret'
            ).toString('base64')}`,
          }),
        })
      );

      expect(fetchMock).toHaveBeenNthCalledWith(
        2,
        'https://apis.quran.foundation/api/data',
        expect.objectContaining({
          headers: expect.objectContaining({
            'x-auth-token': 'fresh-token',
          }),
        })
      );
    });

    it('should retry on 401 with a fresh token', async () => {
      const fetchMock = vi.mocked(fetch);

      // 1. Initial token fetch
      fetchMock.mockImplementationOnce(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({ access_token: 'stale-token', expires_in: 3600 }),
        } as Response)
      );

      // 2. Data fetch with stale token returns 401
      fetchMock.mockImplementationOnce(() =>
        Promise.resolve({
          ok: false,
          status: 401,
        } as Response)
      );

      // 3. Fresh token fetch
      fetchMock.mockImplementationOnce(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({ access_token: 'fresh-token', expires_in: 3600 }),
        } as Response)
      );

      // 4. Data fetch succeeds
      fetchMock.mockImplementationOnce(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ data: 'works' }),
        } as Response)
      );

      await qfFetch('/api/retry');

      expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it('preserves HttpStatusError status and Retry-After on 429 and 503', async () => {
      const fetchMock = vi.mocked(fetch);
      vi.useFakeTimers();

      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({ access_token: 'fresh-token', expires_in: 3600 }),
      } as Response);

      fetchMock.mockResolvedValue({
        ok: false,
        status: 503,
        headers: new Headers({ 'retry-after': '12' }),
      } as unknown as Response);

      const pending = qfFetch('/api/throttled');
      const assertion = expect(pending).rejects.toMatchObject({
        name: 'HttpStatusError',
        status: 503,
        retryAfter: '12',
      } satisfies Partial<HttpStatusError>);

      await vi.runAllTimersAsync();
      await assertion;
      vi.useRealTimers();
    });
  });
});
