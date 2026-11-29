import { describe, expect, it } from 'vitest';
import { HANDOFF_MAX_AGE_MS, parseHandoff, staleHandoffKeys, takeHandoff, writeHandoff, type StorageLike } from './handoff.ts';

const A = '0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0';
const B = '11111111-2222-3333-4444-555555555555';
const PREFIX = 'test-plugin.handoff.';

function memoryStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

describe('parseHandoff', () => {
  it('keeps valid ids in order, lower-cased and de-duplicated', () => {
    const h = parseHandoff({ ids: [B.toUpperCase(), 'nope', A, B], context: 'timeline', expected: 3, returnPath: '/photos', createdAt: 5 });
    expect(h).toEqual({ ids: [B, A], context: 'timeline', expected: 3, returnPath: '/photos', createdAt: 5 });
  });
  it('rejects non-objects and replaces unsafe return paths', () => {
    expect(parseHandoff(null)).toBeNull();
    expect(parseHandoff({ ids: 'x' })).toBeNull();
    expect(parseHandoff({ ids: [], returnPath: '//evil' })?.returnPath).toBe('/');
  });
});

describe('staleHandoffKeys', () => {
  it('finds old and unreadable entries with the prefix only', () => {
    const now = 10 * HANDOFF_MAX_AGE_MS;
    const fresh = JSON.stringify({ ids: [A], createdAt: now - 1000 });
    const old = JSON.stringify({ ids: [A], createdAt: 0 });
    expect(
      staleHandoffKeys(
        PREFIX,
        [
          [`${PREFIX}fresh`, fresh],
          [`${PREFIX}old`, old],
          [`${PREFIX}broken`, '{'],
          ['other.key', old],
        ],
        now,
      ),
    ).toEqual([`${PREFIX}old`, `${PREFIX}broken`]);
  });
});

describe('writeHandoff / takeHandoff', () => {
  it('round-trips once', () => {
    const storage = memoryStorage();
    const key = writeHandoff(storage, PREFIX, { ids: [A], context: 'timeline', expected: 1, returnPath: '/', createdAt: Date.now() });
    expect(takeHandoff(storage, PREFIX, key)?.ids).toEqual([A]);
    expect(takeHandoff(storage, PREFIX, key)).toBeNull();
  });
});
