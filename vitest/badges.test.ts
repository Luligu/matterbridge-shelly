/**
 * @file vitest/badges.test.ts
 * @description Tests for concurrent updates of the shared badge Gist.
 * @author Luca Liguori
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { main } = await vi.importActual<{ main: (args: string[]) => Promise<number> }>('../scripts/badges.mjs');

describe('Badge Gist updates', () => {
  const request = vi.fn<typeof fetch>();
  const warn = vi.fn();
  const error = vi.fn();
  const delays: number[] = [];

  beforeEach(() => {
    vi.stubEnv('GIST_ID', 'test-gist');
    vi.stubEnv('GIST_TOKEN', 'test-token');
    vi.spyOn(console, 'log').mockImplementation(vi.fn());
    vi.spyOn(console, 'warn').mockImplementation(warn.mockClear());
    vi.spyOn(console, 'error').mockImplementation(error.mockClear());
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    delays.length = 0;
    vi.stubGlobal('setTimeout', (resolve: () => void, delay: number) => {
      delays.push(delay);
      resolve();
    });
    request.mockReset();
    request.mockResolvedValueOnce(Response.json({ time: { created: new Date().toISOString() } }));
    request.mockResolvedValueOnce(Response.json({ downloads: 123 }));
    vi.stubGlobal('fetch', request);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  test('should retry only the same badge PATCH when a conflict clears', async () => {
    request.mockResolvedValueOnce(new Response('Conflict', { status: 409 })).mockResolvedValueOnce(Response.json({}));

    expect(await main([])).toBe(0);
    expect(delays).toEqual([1500]);
    expect(request).toHaveBeenCalledTimes(4);
    expect(request).toHaveBeenNthCalledWith(3, 'https://api.github.com/gists/test-gist', expect.objectContaining({ method: 'PATCH' }));
    expect(request.mock.calls[3]).toEqual(request.mock.calls[2]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('attempt 2/5'));
  });

  test('should stop after five attempts when the Gist keeps returning HTTP 409', async () => {
    request.mockImplementation(async () => new Response('Conflict', { status: 409 }));

    expect(await main([])).toBe(1);
    expect(delays).toEqual([1500, 3000, 6000, 12000]);
    expect(request).toHaveBeenCalledTimes(7);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('HTTP 409 updating gist test-gist\nConflict'));
  });

  test('should fail immediately when GitHub rejects the credentials', async () => {
    request.mockResolvedValueOnce(new Response('Bad credentials', { status: 401 }));

    expect(await main([])).toBe(1);
    expect(delays).toEqual([]);
    expect(request).toHaveBeenCalledTimes(3);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('HTTP 401 updating gist test-gist'));
  });
});
