import { describe, expect, it } from 'vitest';
import { createProject, newClip } from './defaults.ts';
import { filmTiles, MAX_TILES } from './filmstrip.ts';
import { insertClip, setSpeed, updateClip } from './ops.ts';
import { SECOND, type Project } from './types.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

/** A 10 s video, then a 4 s video starting 2 s into its source. */
function sample(): Project {
  let n = 0;
  let p = createProject({ assetId: A, kind: 'video', duration: 10 * SECOND, width: 1920, height: 1080 }, () => `c${++n}`);
  p = insertClip(p, newClip('b', { assetId: B, kind: 'video', duration: 6 * SECOND }));
  return updateClip(p, 'b', (c) => ({ ...c, in: 2 * SECOND }));
}

describe('filmTiles', () => {
  it('lays tiles from the clip’s start, the last one cut short', () => {
    const tiles = filmTiles(sample(), 0, 3 * SECOND, 0, 100 * SECOND);
    expect(tiles.map((t) => [t.start / SECOND, t.length / SECOND, t.source / SECOND])).toEqual([
      [0, 3, 0],
      [3, 3, 3],
      [6, 3, 6],
      [9, 1, 9],
    ]);
  });
  it('shows the source from the clip’s in point, at its speed', () => {
    const p = sample();
    expect(filmTiles(p, 1, 2 * SECOND, 0, 100 * SECOND).map((t) => [t.start / SECOND, t.source / SECOND])).toEqual([
      [10, 2],
      [12, 4],
    ]);
    const fast = setSpeed(p, 'b', 2);
    expect(filmTiles(fast, 1, SECOND, 0, 100 * SECOND).map((t) => t.source / SECOND)).toEqual([2, 4]);
  });
  it('keeps only the tiles in view', () => {
    const tiles = filmTiles(sample(), 0, SECOND, 4.5 * SECOND, 6.5 * SECOND);
    expect(tiles.map((t) => t.start / SECOND)).toEqual([4, 5, 6]);
    expect(filmTiles(sample(), 0, SECOND, 20 * SECOND, 30 * SECOND)).toEqual([]);
  });
  it('is bounded', () => {
    expect(filmTiles(sample(), 0, 1000, 0, 100 * SECOND)).toHaveLength(MAX_TILES);
    expect(filmTiles(sample(), 0, 0, 0, SECOND)).toEqual([]);
    expect(filmTiles(sample(), 5, SECOND, 0, SECOND)).toEqual([]);
  });
});
