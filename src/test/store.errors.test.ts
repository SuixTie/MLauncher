import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

import { invoke } from '@tauri-apps/api/core';
import { mrSearch } from '../store';

const invokeMock = vi.mocked(invoke);

const sampleHit = {
  project_id: 'pid-1',
  slug: 'sodium',
  title: 'Sodium',
  description: 'A modern rendering engine',
  downloads: 1234,
  follows: 12,
  icon_url: 'https://example.com/icon.png',
  loaders: ['fabric'],
  categories: ['performance'],
  display_categories: ['performance'],
  latest_version: '1.0.0',
  project_type: 'mod',
  author: 'jellysquid3',
};

function searchPayload(hits: any[], total = hits.length) {
  return JSON.stringify({ hits, total_hits: total });
}

beforeEach(() => {
  vi.useFakeTimers();
  invokeMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('mrSearch error handling', () => {
  it('surfaces the proxy error reason instead of a bare "unavailable"', async () => {
    invokeMock.mockRejectedValue('connection reset');

    const promise = mrSearch('mod', '', [], 20, 0, 'relevance').catch((e) => e);
    await vi.advanceTimersByTimeAsync(15_000);
    const err = await promise;

    expect(err).toBeInstanceOf(Error);
    expect(err.message).toMatch(/Modrinth API unavailable/);
    expect(err.message).toContain('connection reset');
  });

  it('propagates AbortError instead of labeling an aborted search as unavailable', async () => {
    const ctrl = new AbortController();
    ctrl.abort();

    const promise = mrSearch('mod', '', [], 20, 0, 'relevance', ctrl.signal).catch((e) => e);
    await vi.advanceTimersByTimeAsync(1_000);
    const err = await promise;

    expect(err).toBeInstanceOf(DOMException);
    expect(err.name).toBe('AbortError');
    expect(err.message).not.toMatch(/unavailable/i);
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('returns mapped hits on success', async () => {
    invokeMock.mockResolvedValue(searchPayload([sampleHit], 42));

    const result = await mrSearch('mod', 'sodium', [], 20, 0, 'relevance');

    expect(result.total).toBe(42);
    expect(result.hits).toHaveLength(1);
    expect(result.hits[0].id).toBe('pid-1');
    expect(result.hits[0].name).toBe('Sodium');
  });
});

describe('mrSearchDeep prefix totals cache', () => {
  it('reuses cached prefix totals on subsequent deep pages', async () => {
    invokeMock.mockImplementation((_cmd, args) => {
      const url = (args as any).url as string;
      if (url.includes('limit=1')) {
        const prefix = url.match(/query=(\w)/)?.[1] ?? 'x';
        return Promise.resolve(
          JSON.stringify({ hits: [{ ...sampleHit, project_id: 'p-' + prefix }], total_hits: 100 })
        );
      }
      return Promise.resolve(searchPayload([sampleHit], 100));
    });

    const firstPromise = mrSearch('mod', '', [], 20, 9000, 'relevance');
    await vi.advanceTimersByTimeAsync(20_000);
    const first = await firstPromise;

    expect(first.total).toBe(3600); // 36 prefixes × 100
    const callsAfterFirst = invokeMock.mock.calls.length;
    expect(callsAfterFirst).toBe(37); // 36 prefix probes + 1 page fetch

    const secondPromise = mrSearch('mod', '', [], 20, 9020, 'relevance');
    await vi.advanceTimersByTimeAsync(5_000);
    const second = await secondPromise;

    expect(second.total).toBe(3600);
    expect(invokeMock.mock.calls.length).toBe(callsAfterFirst + 1); // only the page fetch
  });

  it('does not cache a scan where every prefix failed', async () => {
    // Distinct type+sort → distinct _deepTotals key, isolated from the other test's cache
    let call = 0;
    invokeMock.mockImplementation((_cmd, args) => {
      const url = (args as any).url as string;
      call++;
      if (url.includes('limit=1')) {
        // Fail all probes of the first scan (3 attempts each), succeed on the second scan
        return call <= 36 * 3
          ? Promise.reject('network down')
          : Promise.resolve(JSON.stringify({ hits: [sampleHit], total_hits: 50 }));
      }
      return Promise.resolve(searchPayload([sampleHit], 50));
    });

    const firstPromise = mrSearch('shader', '', [], 20, 9000, 'downloads');
    await vi.advanceTimersByTimeAsync(300_000); // covers retry sleeps + 36 probes
    const first = await firstPromise;
    expect(first.total).toBe(0); // every prefix failed → no cached totals

    const secondPromise = mrSearch('shader', '', [], 20, 9000, 'downloads');
    await vi.advanceTimersByTimeAsync(60_000);
    const second = await secondPromise;
    expect(second.total).toBe(1800); // 36 × 50 — scan was retried, not served from cache
  });
});
