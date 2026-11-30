import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/services/reciters/cached', () => ({
  getAllRecitersCached: vi.fn().mockResolvedValue([{ id: 'test-reciter' }]),
}));

import { GET } from './route';

const request = (headers: Record<string, string>) =>
  new NextRequest('http://localhost/api/reciters', { headers });

describe('GET /api/reciters', () => {
  it('returns JSON without manually compressing for Cloudflare', async () => {
    const response = await GET(
      request({ 'accept-encoding': 'gzip', 'cf-ray': 'test-ray' })
    );

    expect(response.headers.get('content-encoding')).toBeNull();
    expect(await response.json()).toEqual([{ id: 'test-reciter' }]);
  });

  it('returns JSON without manually compressing for other hosts', async () => {
    const response = await GET(request({ 'accept-encoding': 'gzip' }));

    expect(response.headers.get('content-encoding')).toBeNull();
    expect(await response.json()).toEqual([{ id: 'test-reciter' }]);
  });
});
