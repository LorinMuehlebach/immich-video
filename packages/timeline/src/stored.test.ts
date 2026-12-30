import { describe, expect, it } from 'vitest';
import { createProject, insertClip, newClip, SECOND } from './index.ts';
import { parseProject, parseRenderLink, projectAssetIds, readStored, saveConflict, storedRevision, toStored } from './stored.ts';
import { formatTime, snapToFrame, stepFrames } from './frames.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function sample() {
  let n = 0;
  const newId = () => `c${++n}`;
  const p = createProject({ assetId: A, kind: 'video', duration: 8 * SECOND, width: 1920, height: 1080 }, newId);
  return insertClip(p, newClip(newId(), { assetId: B, kind: 'image' }));
}

describe('readStored', () => {
  it('tells no project, a project and its revision apart', () => {
    expect(readStored(undefined)).toEqual({ kind: 'none' });
    const p = sample();
    expect(readStored(toStored(p, 'r1'))).toEqual({ kind: 'project', project: p, revision: 'r1' });
    // From before revisions.
    expect(storedRevision(readStored(toStored(p)))).toBeNull();
  });

  it('marks a project it can’t read as unreadable, never as none', () => {
    expect(readStored({ ...toStored(sample()), version: 2 })).toEqual({ kind: 'unreadable', reason: 'newer' });
    expect(readStored({ ...toStored(sample()), anchorAssetId: 'x' })).toEqual({ kind: 'unreadable', reason: 'damaged' });
    expect(readStored('garbage')).toEqual({ kind: 'unreadable', reason: 'damaged' });
    expect(readStored({ version: 0 })).toEqual({ kind: 'unreadable', reason: 'damaged' });
  });
});

describe('saveConflict', () => {
  const stored = (revision?: string) => readStored(toStored(sample(), revision));
  it('saves over the revision it read', () => {
    expect(saveConflict({ exists: true, revision: 'r1' }, stored('r1'))).toBe('none');
    expect(saveConflict({ exists: true, revision: null }, stored())).toBe('none');
    // Removed meanwhile: nothing to replace.
    expect(saveConflict({ exists: true, revision: 'r1' }, { kind: 'none' })).toBe('none');
    expect(saveConflict({ exists: false, revision: null }, { kind: 'none' })).toBe('none');
  });
  it('sees a save from elsewhere', () => {
    expect(saveConflict({ exists: true, revision: 'r1' }, stored('r2'))).toBe('changed');
    // An older editor saved it (it drops the revision).
    expect(saveConflict({ exists: true, revision: 'r1' }, stored())).toBe('changed');
    // A new project, but one was stored meanwhile (another tab or device).
    expect(saveConflict({ exists: false, revision: null }, stored('r9'))).toBe('changed');
  });
  it('never saves over a project it can’t read', () => {
    expect(saveConflict({ exists: true, revision: 'r1' }, { kind: 'unreadable', reason: 'newer' })).toBe('unreadable');
  });
});

describe('parseProject', () => {
  it('round-trips a project', () => {
    const p = sample();
    expect(parseProject(toStored(p))).toEqual(p);
  });
  it('rejects other versions and missing anchors', () => {
    expect(parseProject({ ...toStored(sample()), version: 2 })).toBeNull();
    expect(parseProject({ ...toStored(sample()), anchorAssetId: 'x' })).toBeNull();
    expect(parseProject(null)).toBeNull();
  });
  it('clamps values and drops broken or duplicate clips', () => {
    const stored = toStored(sample()) as { clips: Record<string, unknown>[] };
    const video = stored.clips[0]!;
    stored.clips = [
      { ...video, in: -5, out: 99 * SECOND, color: { exposure: 50, contrast: 'x' }, audio: { volume: 9, fadeIn: 20 * SECOND } },
      { ...video },
      { ...video, id: 'bad', assetId: 'nope' },
      { ...video, id: 'bad2', kind: 'gif' },
      { ...stored.clips[1]!, out: 999 * 60 * SECOND, transform: { rotate: 45, crop: { x: 0.5, y: 0, w: 0.9, h: 1 } } },
    ];
    const p = parseProject(stored)!;
    expect(p.clips).toHaveLength(2);
    const [v, img] = p.clips;
    expect([v!.in, v!.out]).toEqual([0, 8 * SECOND]);
    expect(v!.color.exposure).toBe(5);
    expect(v!.color.contrast).toBe(0);
    expect(v!.audio.volume).toBe(2);
    expect(v!.audio.fadeIn).toBe(8 * SECOND);
    expect(img!.out).toBe(60 * SECOND);
    expect(img!.transform.rotate).toBe(0);
    expect(img!.transform.crop).toEqual({ x: 0.5, y: 0, w: 0.5, h: 1 });
  });
  it('reads speeds, defaulting to normal for older projects', () => {
    const stored = toStored(sample()) as { clips: Record<string, unknown>[] };
    const video = stored.clips[0]!;
    delete video.speed;
    stored.clips = [video, { ...video, id: 'fast', speed: 99 }, { ...stored.clips[1]!, speed: 2 }];
    const [v, fast, img] = parseProject(stored)!.clips;
    expect(v!.speed).toBe(1);
    expect(fast!.speed).toBe(4);
    expect(img!.speed).toBe(1);
  });
  it('fixes the canvas', () => {
    const stored = { ...toStored(sample()), canvas: { width: 1919, height: 1081, fps: { num: 0, den: 1 } } };
    expect(parseProject(stored)!.canvas).toEqual({ width: 1920, height: 1082, fps: { num: 30, den: 1 } });
  });
});

describe('render link and asset ids', () => {
  it('reads a render link', () => {
    expect(parseRenderLink({ app: 'immich-video', anchorAssetId: A.toUpperCase(), renderedAt: 'x' })).toEqual({ app: 'immich-video', anchorAssetId: A, renderedAt: 'x' });
    expect(parseRenderLink({ app: 'other', anchorAssetId: A })).toBeNull();
  });
  it('lists the anchor first, once', () => {
    expect(projectAssetIds(sample())).toEqual([A, B]);
  });
});

describe('frames', () => {
  it('snaps to 29.97 fps frames', () => {
    const fps = { num: 30000, den: 1001 };
    expect(snapToFrame(1_000_000, fps)).toBe(1_001_000);
  });
  it('steps whole frames from wherever the playhead is', () => {
    const fps = { num: 30000, den: 1001 };
    // Frame 30 starts at 1.001 s; 1.01 s is inside it.
    expect(stepFrames(1_010_000, 1, fps)).toBe(1_034_367);
    expect(stepFrames(1_010_000, -1, fps)).toBe(967_633);
    expect(stepFrames(1_001_000, -1, fps)).toBe(967_633);
    // Exactly on a frame start (rounded down to a whole microsecond) counts as that frame.
    expect(stepFrames(stepFrames(0, 7, fps), 1, fps)).toBe(stepFrames(0, 8, fps));
    expect(stepFrames(0, 1, { num: 30, den: 1 })).toBe(33_333);
  });
  it('formats times', () => {
    expect(formatTime(62.54 * SECOND)).toBe('1:02.5');
    expect(formatTime(59.96 * SECOND)).toBe('1:00.0');
    expect(formatTime(5 * SECOND, 0)).toBe('0:05');
  });
});
