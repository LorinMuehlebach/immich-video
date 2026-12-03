import { describe, expect, it } from 'vitest';
import { MAX_IMAGE_DURATION, MAX_SPEED, MIN_CLIP, MIN_SPEED, createProject, newClip } from './defaults.ts';
import {
  applyColorToAll,
  cropForAspect,
  setCanvasAspect,
  clipStarts,
  cutPoints,
  insertClip,
  locate,
  clipSpans,
  moveClip,
  reorderIndex,
  trimTargets,
  projectDuration,
  removeClip,
  rotateQuarter,
  setColor,
  setSpeed,
  sourceAt,
  offsetOf,
  splitAt,
  trimClip,
  followTime,
} from './ops.ts';
import { SECOND, type Project } from './types.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function ids() {
  let n = 0;
  return () => `c${++n}`;
}

/** Anchor video A (10 s), photo B (3 s), video C (4 s). */
function sample(): { project: Project; newId: () => string } {
  const newId = ids();
  let project = createProject({ assetId: A, kind: 'video', duration: 10 * SECOND, width: 1920, height: 1080 }, newId);
  project = insertClip(project, newClip(newId(), { assetId: B, kind: 'image', width: 4000, height: 3000 }));
  project = insertClip(project, newClip(newId(), { assetId: C, kind: 'video', duration: 4 * SECOND }));
  return { project, newId };
}

describe('createProject', () => {
  it('starts with the anchor and takes its size', () => {
    const p = createProject({ assetId: A, kind: 'video', duration: 5 * SECOND, width: 1081, height: 1921 }, ids());
    expect(p.anchorAssetId).toBe(A);
    expect(p.clips).toHaveLength(1);
    expect(p.canvas).toEqual({ width: 1082, height: 1922, fps: { num: 30, den: 1 } });
  });
  it('keeps the long edge at 4K', () => {
    const p = createProject({ assetId: A, kind: 'image', width: 8000, height: 6000 }, ids());
    expect(p.canvas.width).toBe(3840);
    expect(p.canvas.height).toBe(2880);
  });
});

describe('timeline queries', () => {
  it('adds up lengths and starts', () => {
    const { project } = sample();
    expect(projectDuration(project)).toBe(17 * SECOND);
    expect(clipStarts(project)).toEqual([0, 10 * SECOND, 13 * SECOND]);
    expect(cutPoints(project)).toEqual([0, 10 * SECOND, 13 * SECOND, 17 * SECOND]);
  });
  it('locates the clip and its source time', () => {
    const { project } = sample();
    expect(locate(project, 0)?.index).toBe(0);
    const at = locate(project, 14 * SECOND)!;
    expect(at.index).toBe(2);
    expect(at.offset).toBe(SECOND);
    expect(at.sourceTime).toBe(SECOND);
    expect(locate(project, 10 * SECOND)?.index).toBe(1);
    expect(locate(project, 17 * SECOND)).toBeNull();
    expect(locate(project, -1)).toBeNull();
  });
});

describe('splitAt', () => {
  it('splits a video in two pieces that play the same frames', () => {
    const { project, newId } = sample();
    const split = splitAt(project, 4 * SECOND, newId);
    expect(split.clips).toHaveLength(4);
    const [first, second] = split.clips;
    expect([first!.in, first!.out]).toEqual([0, 4 * SECOND]);
    expect([second!.in, second!.out]).toEqual([4 * SECOND, 10 * SECOND]);
    expect(second!.id).not.toBe(first!.id);
    expect(projectDuration(split)).toBe(projectDuration(project));
    // The original is untouched.
    expect(project.clips).toHaveLength(3);
  });
  it('splits on a frame', () => {
    const { project, newId } = sample();
    const split = splitAt(project, 1_010_000, newId); // 30 fps: frame 30 starts at 1 s, frame 31 at 1.0333 s
    expect(split.clips[0]!.out).toBe(SECOND);
  });
  it('gives the fade-in to the first piece and the fade-out to the second', () => {
    const { project, newId } = sample();
    const faded = { ...project, clips: project.clips.map((c, i) => (i === 0 ? { ...c, audio: { ...c.audio, fadeIn: SECOND, fadeOut: 2 * SECOND } } : c)) };
    const [first, second] = splitAt(faded, 5 * SECOND, newId).clips;
    expect([first!.audio.fadeIn, first!.audio.fadeOut]).toEqual([SECOND, 0]);
    expect([second!.audio.fadeIn, second!.audio.fadeOut]).toEqual([0, 2 * SECOND]);
  });
  it('does nothing on a cut or too close to one', () => {
    const { project, newId } = sample();
    expect(splitAt(project, 10 * SECOND, newId)).toBe(project);
    expect(splitAt(project, 10 * SECOND - MIN_CLIP / 2, newId)).toBe(project);
    expect(splitAt(project, 99 * SECOND, newId)).toBe(project);
  });
});

describe('trimClip', () => {
  it('moves a video start and end within the source', () => {
    const { project } = sample();
    const id = project.clips[0]!.id;
    const t1 = trimClip(project, id, 'start', 2 * SECOND);
    expect(t1.clips[0]!.in).toBe(2 * SECOND);
    const t2 = trimClip(t1, id, 'end', 99 * SECOND);
    expect(t2.clips[0]!.out).toBe(10 * SECOND);
    const t3 = trimClip(t2, id, 'end', 0);
    expect(t3.clips[0]!.out).toBe(2 * SECOND + MIN_CLIP);
    expect(trimClip(t3, id, 'start', -5).clips[0]!.in).toBe(0);
  });
  it('changes a photo length from either edge', () => {
    const { project } = sample();
    const id = project.clips[1]!.id;
    expect(trimClip(project, id, 'end', 5 * SECOND).clips[1]!.out).toBe(5 * SECOND);
    // Dragging the start 1 s right makes it 1 s shorter.
    const shorter = trimClip(project, id, 'start', SECOND).clips[1]!;
    expect([shorter.in, shorter.out]).toEqual([0, 2 * SECOND]);
    expect(trimClip(project, id, 'end', 10 * 60 * SECOND).clips[1]!.out).toBe(MAX_IMAGE_DURATION);
  });
  it('shortens fades that no longer fit', () => {
    const { project } = sample();
    const id = project.clips[0]!.id;
    const faded = { ...project, clips: project.clips.map((c, i) => (i === 0 ? { ...c, audio: { ...c.audio, fadeIn: 6 * SECOND, fadeOut: 3 * SECOND } } : c)) };
    const t = trimClip(faded, id, 'end', 7 * SECOND).clips[0]!;
    expect(t.audio.fadeIn + t.audio.fadeOut).toBeLessThanOrEqual(7 * SECOND);
    expect(t.audio.fadeIn).toBe(6 * SECOND);
    expect(t.audio.fadeOut).toBe(SECOND);
  });
});

describe('setSpeed', () => {
  it('changes a video clip’s length on the timeline, not its part of the source', () => {
    const { project } = sample();
    const id = project.clips[0]!.id;
    const fast = setSpeed(project, id, 2);
    expect(fast.clips[0]!).toMatchObject({ in: 0, out: 10 * SECOND, speed: 2 });
    expect(projectDuration(fast)).toBe(12 * SECOND);
    expect(clipStarts(fast)).toEqual([0, 5 * SECOND, 8 * SECOND]);
    const slow = setSpeed(project, id, 0.5);
    expect(projectDuration(slow)).toBe(27 * SECOND);
  });
  it('maps timeline time to source time at the clip’s speed', () => {
    const { project } = sample();
    const p = setSpeed(trimClip(project, project.clips[0]!.id, 'start', 2 * SECOND), project.clips[0]!.id, 2);
    const at = locate(p, SECOND)!;
    expect(at.sourceTime).toBe(4 * SECOND);
    expect(sourceAt(p.clips[0]!, SECOND)).toBe(4 * SECOND);
    expect(offsetOf(p.clips[0]!, 4 * SECOND)).toBe(SECOND);
    // The next clip starts after (10 - 2) / 2 = 4 s.
    expect(locate(p, 4 * SECOND)?.index).toBe(1);
  });
  it('splits a fast clip so both pieces play the same frames', () => {
    const { project, newId } = sample();
    const p = setSpeed(project, project.clips[0]!.id, 2);
    const [first, second] = splitAt(p, 2 * SECOND, newId).clips;
    expect([first!.in, first!.out, first!.speed]).toEqual([0, 4 * SECOND, 2]);
    expect([second!.in, second!.out, second!.speed]).toEqual([4 * SECOND, 10 * SECOND, 2]);
  });
  it('keeps trims at least MIN_CLIP long on the timeline', () => {
    const { project } = sample();
    const id = project.clips[0]!.id;
    const p = trimClip(setSpeed(project, id, 4), id, 'end', 0);
    expect(p.clips[0]!.out).toBe(4 * MIN_CLIP);
  });
  it('clamps, rounds and ignores photos', () => {
    const { project } = sample();
    expect(setSpeed(project, project.clips[0]!.id, 100).clips[0]!.speed).toBe(MAX_SPEED);
    expect(setSpeed(project, project.clips[0]!.id, 0).clips[0]!.speed).toBe(MIN_SPEED);
    expect(setSpeed(project, project.clips[0]!.id, 1.234).clips[0]!.speed).toBe(1.23);
    expect(setSpeed(project, project.clips[1]!.id, 2)).toBe(project);
    expect(setSpeed(project, project.clips[0]!.id, 1)).toBe(project);
  });
  it('shortens fades that no longer fit', () => {
    const { project } = sample();
    const faded = { ...project, clips: project.clips.map((c, i) => (i === 0 ? { ...c, audio: { ...c.audio, fadeIn: 3 * SECOND, fadeOut: 3 * SECOND } } : c)) };
    const c = setSpeed(faded, project.clips[0]!.id, 4).clips[0]!;
    expect(c.audio.fadeIn + c.audio.fadeOut).toBeLessThanOrEqual(2.5 * SECOND);
  });
});

describe('followTime', () => {
  it('keeps the frame of a clip whose speed changes', () => {
    const { project } = sample();
    const fast = setSpeed(project, 'c1', 2);
    // 4 s into A shows its 4 s; at 2× that is 2 s into it.
    expect(followTime(project, fast, 4 * SECOND)).toBe(2 * SECOND);
    const slow = setSpeed(project, 'c1', 0.5);
    expect(followTime(project, slow, 4 * SECOND)).toBe(8 * SECOND);
  });

  it('keeps the frame of a later clip when an earlier one gets shorter', () => {
    const { project } = sample();
    const fast = setSpeed(project, 'c1', 2);
    // 1 s into C (starts at 13 s) → C now starts at 8 s.
    expect(followTime(project, fast, 14 * SECOND)).toBe(9 * SECOND);
  });

  it('stays inside the clip, and leaves the time when nothing showed or the clip is gone', () => {
    const { project } = sample();
    const trimmed = trimClip(project, 'c1', 'end', 3 * SECOND);
    expect(followTime(project, trimmed, 5 * SECOND)).toBe(3 * SECOND - 1);
    expect(followTime(project, project, 99 * SECOND)).toBe(99 * SECOND);
    expect(followTime(project, removeClip(project, 'c1'), 5 * SECOND)).toBe(5 * SECOND);
  });
});

describe('reordering', () => {
  it('moves and removes clips', () => {
    const { project } = sample();
    const [a, b, c] = project.clips.map((x) => x.id);
    expect(moveClip(project, c!, 0).clips.map((x) => x.id)).toEqual([c, a, b]);
    expect(moveClip(project, a!, 99).clips.map((x) => x.id)).toEqual([b, c, a]);
    expect(moveClip(project, a!, 0)).toBe(project);
    expect(removeClip(project, b!).clips.map((x) => x.id)).toEqual([a, c]);
    expect(removeClip(project, 'nope')).toBe(project);
  });
  it('finds where a dragged clip goes from the middles of the others', () => {
    const { project } = sample();
    const ids = project.clips.map((c) => c.id);
    const mid = clipSpans(project).map((s) => (s.from + s.to) / 2);
    expect(reorderIndex(project, ids[2]!, 0)).toBe(0);
    expect(reorderIndex(project, ids[2]!, mid[0]! + 1)).toBe(1);
    expect(reorderIndex(project, ids[0]!, mid[1]! - 1)).toBe(0);
    expect(reorderIndex(project, ids[0]!, mid[1]! + 1)).toBe(1);
    expect(reorderIndex(project, ids[0]!, mid[2]! + 1)).toBe(2);
    expect(moveClip(project, ids[0]!, reorderIndex(project, ids[0]!, mid[2]! + 1)).clips.map((c) => c.id)).toEqual([ids[1], ids[2], ids[0]]);
  });
});

describe('look', () => {
  it('rotates in quarter turns both ways', () => {
    const { project } = sample();
    const id = project.clips[0]!.id;
    expect(rotateQuarter(project, id).clips[0]!.transform.rotate).toBe(90);
    expect(rotateQuarter(project, id, -1).clips[0]!.transform.rotate).toBe(270);
  });
  it('copies one clip’s colour to all', () => {
    const { project } = sample();
    const id = project.clips[1]!.id;
    const all = applyColorToAll(setColor(project, id, { exposure: 1, saturation: 20 }), id);
    expect(all.clips.every((c) => c.color.exposure === 1 && c.color.saturation === 20)).toBe(true);
  });
});

describe('formats', () => {
  it('crops centred to an aspect', () => {
    const { project } = sample();
    const video = project.clips[0]!; // 1920×1080
    const square = cropForAspect(video, 1);
    expect(square.h).toBe(1);
    expect(square.w).toBeCloseTo(1080 / 1920);
    expect(square.x).toBeCloseTo((1 - 1080 / 1920) / 2);
    const tall = cropForAspect(video, 16 / 9 / 2);
    expect(tall.w).toBeCloseTo(0.5);
    expect(cropForAspect(video, null)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    // Turned a quarter, the same video is portrait: a 9:16 crop takes all of it.
    const turned = rotateQuarter(project, video.id).clips[0]!;
    const portrait = cropForAspect(turned, 9 / 16);
    expect(portrait.w).toBeCloseTo(1);
    expect(portrait.h).toBeCloseTo(1);
  });
  it('changes the canvas keeping its long edge', () => {
    const { project } = sample();
    expect(setCanvasAspect(project, 9 / 16).canvas).toMatchObject({ width: 1080, height: 1920 });
    expect(setCanvasAspect(project, 1).canvas).toMatchObject({ width: 1920, height: 1920 });
    expect(setCanvasAspect(setCanvasAspect(project, 1), null).canvas).toMatchObject({ width: 1920, height: 1080 });
    expect(setCanvasAspect(project, 16 / 9)).toBe(project);
  });
});

describe('trimTargets', () => {
  it('offers the frame under the playhead for both edges of the video it is in', () => {
    const { project } = sample();
    const [a] = project.clips.map((c) => c.id);
    expect(trimTargets(project, a!, 'start', 4 * SECOND, [])).toEqual([4 * SECOND]);
    expect(trimTargets(project, a!, 'end', 4 * SECOND, [])).toEqual([4 * SECOND]);
    // The playhead in another clip: nothing for the start.
    expect(trimTargets(project, a!, 'start', 11 * SECOND, [])).toEqual([]);
  });
  it('lands the end on timeline marks after the clip’s start, at its speed', () => {
    const { project } = sample();
    const c = project.clips[2]!;
    const start = clipSpans(project)[2]!.start;
    const fast = setSpeed(project, c.id, 2);
    expect(trimTargets(project, c.id, 'end', 0, [start - SECOND, start + SECOND])).toEqual([c.in + SECOND]);
    expect(trimTargets(fast, c.id, 'end', 0, [start + SECOND])).toEqual([c.in + 2 * SECOND]);
  });
  it('sets a photo’s length from either edge', () => {
    const { project } = sample();
    const photo = project.clips[1]!;
    const start = clipSpans(project)[1]!.start;
    expect(trimTargets(project, photo.id, 'end', 0, [start + 2 * SECOND])).toEqual([2 * SECOND]);
    const [t] = trimTargets(project, photo.id, 'start', 0, [start + 2 * SECOND]);
    expect(trimClip(project, photo.id, 'start', t!).clips[1]!.out).toBe(2 * SECOND);
  });
});
