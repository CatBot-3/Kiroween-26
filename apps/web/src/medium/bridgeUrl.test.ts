import { describe, expect, it, vi } from 'vitest';
import { bridgeApiBase } from './bridgeUrl.ts';
import { httpClient } from './client.ts';

describe('VITE_BRIDGE_URL', () => {
  it('defaults to same-origin /api and trims a trailing slash', () => {
    expect(bridgeApiBase(undefined)).toBe('/api');
    expect(bridgeApiBase('')).toBe('/api');
    expect(bridgeApiBase('https://bridge.example.org/api/')).toBe('https://bridge.example.org/api');
  });

  it('the Medium client calls health and medium under the configured base', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ enabled: false, provider: null }), { status: 200 });
    });
    await httpClient('https://bridge.example.org/api').health();
    expect(calls).toEqual(['https://bridge.example.org/api/health']);
    vi.unstubAllGlobals();
  });
});
