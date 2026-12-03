import { describe, expect, it } from 'vitest';
import { createProject, newClip } from './defaults.ts';
import { missingClips, missingOverlayCount, removeMissing } from './missing.ts';
import { projectAssetIds } from './stored.ts';
import { insertClip } from './ops.ts';
import { addImageOverlay, addTextOverlay } from './overlays.ts';
import { SECOND, type Project } from './types.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

/** A video (A), a photo (B), the video again (A, split), a text, and a sticker (C). */
function sample(): Project {
  let n = 0;
  let p = createProject({ assetId: A, kind: 'video', duration: 10 * SECOND, width: 1920, height: 1080 }, () => `c${++n}`);
  p = insertClip(p, newClip('photo', { assetId: B, kind: 'image' }));
  p = insertClip(p, newClip('again', { assetId: A, kind: 'video', duration: 10 * SECOND }));
  p = addTextOverlay(p, 't1');
  return addImageOverlay(p, { assetId: C, width: 100, height: 100 }, 'o1');
}

describe('missing assets', () => {
  it('lists every asset once', () => {
    expect(projectAssetIds(sample())).toEqual([A, B, C]);
  });
  it('finds the clips and photo overlays using them', () => {
    const p = sample();
    expect(missingClips(p, new Set([A])).map((c) => c.id)).toEqual(['c1', 'again']);
    expect(missingOverlayCount(p, new Set([C]))).toBe(1);
    expect(missingOverlayCount(p, new Set([A]))).toBe(0);
  });
  it('removes them, keeping texts', () => {
    const p = removeMissing(sample(), new Set([A, C]));
    expect(p.clips.map((c) => c.id)).toEqual(['photo']);
    expect(p.overlays.map((o) => o.id)).toEqual(['t1']);
  });
  it('keeps the clips when none would be left, and changes nothing when nothing is missing', () => {
    const p = sample();
    const all = removeMissing(p, new Set([A, B, C]));
    expect(all.clips).toBe(p.clips);
    expect(all.overlays.map((o) => o.id)).toEqual(['t1']);
    expect(removeMissing(p, new Set())).toBe(p);
    expect(removeMissing(p, new Set(['dddddddd-dddd-4ddd-8ddd-dddddddddddd']))).toBe(p);
  });
});
