import { describe, expect, it } from 'vitest';
import { clipGainAt, transitionGain } from './audio.ts';
import { MAX_TRANSITION, MIN_TRANSITION, createProject, newClip } from './defaults.ts';
import {
  clipSpans,
  clipStarts,
  cutPoints,
  insertClip,
  locate,
  moveClip,
  overlapAfter,
  projectDuration,
  setAllTransitions,
  setTransition,
  splitAt,
  transitionAt,
  transitionLayers,
} from './ops.ts';
import { parseProject, toStored } from './stored.ts';
import { SECOND, type Project } from './types.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function ids() {
  let n = 0;
  return () => `c${++n}`;
}

/** Video A (10 s), photo B (3 s), video C (4 s): ids c1, c2, c3. */
function sample(): { project: Project; newId: () => string } {
  const newId = ids();
  let project = createProject({ assetId: A, kind: 'video', duration: 10 * SECOND, width: 1920, height: 1080 }, newId);
  project = insertClip(project, newClip(newId(), { assetId: B, kind: 'image', width: 4000, height: 3000 }));
  project = insertClip(project, newClip(newId(), { assetId: C, kind: 'video', duration: 4 * SECOND }));
  return { project, newId };
}

const dissolve = (duration = SECOND) => ({ kind: 'dissolve' as const, duration });

describe('transitions on the timeline', () => {
  it('overlap the clips, so the project gets shorter', () => {
    const { project } = sample();
    expect(projectDuration(project)).toBe(17 * SECOND);
    const p = setTransition(project, 'c1', dissolve());
    expect(overlapAfter(p, 0)).toBe(SECOND);
    expect(clipStarts(p)).toEqual([0, 9 * SECOND, 12 * SECOND]);
    expect(projectDuration(p)).toBe(16 * SECOND);
  });

  it('are at most half of either clip', () => {
    const { project } = sample();
    const p = setTransition(project, 'c2', dissolve(MAX_TRANSITION));
    // Photo 3 s, video 4 s: at most 1.5 s.
    expect(overlapAfter(p, 1)).toBe(1.5 * SECOND);
    expect(overlapAfter(p, 2)).toBe(0); // the last clip has no next one
  });

  it('put the cut in the middle', () => {
    const p = setTransition(sample().project, 'c1', dissolve());
    const spans = clipSpans(p);
    expect(spans[0]).toEqual({ start: 0, end: 10 * SECOND, from: 0, to: 9.5 * SECOND });
    expect(spans[1]).toEqual({ start: 9 * SECOND, end: 12 * SECOND, from: 9.5 * SECOND, to: 12 * SECOND });
    expect(cutPoints(p)).toEqual([0, 9.5 * SECOND, 12 * SECOND, 16 * SECOND]);
    expect(locate(p, 9.4 * SECOND)!.index).toBe(0);
    const second = locate(p, 9.6 * SECOND)!;
    expect(second.index).toBe(1);
    expect(second.offset).toBe(0.6 * SECOND);
  });

  it('show both clips while they overlap', () => {
    const p = setTransition(sample().project, 'c1', dissolve());
    expect(transitionAt(p, 8.9 * SECOND)).toBeNull();
    const t = transitionAt(p, 9.25 * SECOND)!;
    expect(t.kind).toBe('dissolve');
    expect(t.progress).toBeCloseTo(0.25);
    expect(t.from.index).toBe(0);
    expect(t.from.sourceTime).toBe(9.25 * SECOND);
    expect(t.to.index).toBe(1);
    expect(t.to.offset).toBe(0.25 * SECOND);
    expect(transitionAt(p, 10 * SECOND)).toBeNull();
  });

  it('move with their clip and are dropped from the first half of a split', () => {
    const { project, newId } = sample();
    let p = setTransition(project, 'c1', dissolve());
    p = splitAt(p, 4 * SECOND, newId);
    expect(p.clips.map((c) => c.transition?.kind ?? null)).toEqual([null, 'dissolve', null, null]);
    p = moveClip(p, 'c4', 3);
    expect(p.clips.map((c) => c.id)).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(p.clips[3]!.transition?.kind).toBe('dissolve');
    expect(overlapAfter(p, 3)).toBe(0);
  });

  it('are clamped and can be set on every cut', () => {
    const { project } = sample();
    expect(setTransition(project, 'c1', dissolve(50 * SECOND)).clips[0]!.transition!.duration).toBe(MAX_TRANSITION);
    expect(setTransition(project, 'c1', dissolve(1)).clips[0]!.transition!.duration).toBe(MIN_TRANSITION);
    const all = setAllTransitions(project, { kind: 'black', duration: SECOND });
    expect(all.clips.map((c) => c.transition?.kind ?? null)).toEqual(['black', 'black', null]);
    expect(setAllTransitions(all, null).clips.every((c) => c.transition === null)).toBe(true);
  });

  it('are stored and read back; older projects have cuts', () => {
    const p = setTransition(sample().project, 'c1', { kind: 'white', duration: 2 * SECOND });
    const back = parseProject(toStored(p))!;
    expect(back.clips[0]!.transition).toEqual({ kind: 'white', duration: 2 * SECOND });
    expect(back.clips[1]!.transition).toBeNull();
    const old = toStored(sample().project) as { clips: Record<string, unknown>[] };
    for (const c of old.clips) delete c.transition;
    expect(parseProject(old)!.clips.every((c) => c.transition === null)).toBe(true);
    const bad = toStored(p) as { clips: Record<string, unknown>[] };
    bad.clips[0]!.transition = { kind: 'wipe', duration: SECOND };
    expect(parseProject(bad)!.clips[0]!.transition).toBeNull();
  });
});

describe('transitionLayers', () => {
  it('dissolves the incoming clip over the outgoing one', () => {
    expect(transitionLayers('dissolve', 0)).toEqual({ from: { alpha: 1, dip: 0 }, to: null });
    expect(transitionLayers('dissolve', 0.3)).toEqual({ from: { alpha: 1, dip: 0 }, to: { alpha: 0.3, dip: 0 } });
  });

  it('dips through the colour: out in the first half, in in the second', () => {
    expect(transitionLayers('black', 0.25)).toEqual({ from: { alpha: 1, dip: 0.5 }, to: null });
    expect(transitionLayers('black', 0.5)).toEqual({ from: null, to: { alpha: 1, dip: 1 } });
    expect(transitionLayers('white', 0.75)).toEqual({ from: null, to: { alpha: 1, dip: 0.5 } });
  });
});

describe('sound in transitions', () => {
  // Two videos so both clips have sound: A 10 s, C 4 s.
  function videos(kind: 'dissolve' | 'black') {
    const newId = ids();
    let p = createProject({ assetId: A, kind: 'video', duration: 10 * SECOND }, newId);
    p = insertClip(p, newClip(newId(), { assetId: C, kind: 'video', duration: 4 * SECOND }));
    return setTransition(p, 'c1', { kind, duration: 2 * SECOND });
  }

  it('crossfades in a dissolve', () => {
    const p = videos('dissolve');
    // Overlap: timeline 8..10 s = clip 1 at 8..10 s, clip 2 at 0..2 s.
    expect(transitionGain(p, 0, 7 * SECOND)).toBe(1);
    expect(transitionGain(p, 0, 8.5 * SECOND)).toBeCloseTo(0.75);
    expect(transitionGain(p, 1, 0.5 * SECOND)).toBeCloseTo(0.25);
    expect(transitionGain(p, 1, 3 * SECOND)).toBe(1);
  });

  it('dips in a dip to black', () => {
    const p = videos('black');
    expect(transitionGain(p, 0, 8.5 * SECOND)).toBeCloseTo(0.5);
    expect(transitionGain(p, 0, 9.5 * SECOND)).toBe(0);
    expect(transitionGain(p, 1, 0.5 * SECOND)).toBe(0);
    expect(transitionGain(p, 1, 1.5 * SECOND)).toBeCloseTo(0.5);
  });

  it('multiplies with the clip volume', () => {
    const p = videos('dissolve');
    const half = { ...p, clips: p.clips.map((c) => ({ ...c, audio: { ...c.audio, volume: 0.5 } })) };
    expect(clipGainAt(half, 0, 9 * SECOND)).toBeCloseTo(0.25);
  });
});
