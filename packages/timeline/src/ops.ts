// Editing operations. Each returns a new project and leaves the old one untouched, so the
// editor's undo history is just a list of projects.
import { MAX_IMAGE_DURATION, MAX_SPEED, MAX_TRANSITION, MIN_CLIP, MIN_SPEED, MIN_TRANSITION } from './defaults.ts';
import { snapToFrame } from './frames.ts';
import type { Clip, ColorAdjust, Micros, Project, Transform, Transition, TransitionKind } from './types.ts';

/** How long the clip plays on the timeline: its part of the source at its speed. */
export const clipLength = (clip: Clip): Micros => Math.round((clip.out - clip.in) / clip.speed);

/** The source time that shows `offset` microseconds into the clip. */
export const sourceAt = (clip: Clip, offset: Micros): Micros => clip.in + Math.round(offset * clip.speed);

/** How far into the clip source time `sourceTime` plays (the inverse of sourceAt). */
export const offsetOf = (clip: Clip, sourceTime: Micros): Micros => Math.round((sourceTime - clip.in) / clip.speed);

/** The shortest part of the source a clip may keep: MIN_CLIP on the timeline at its speed. */
const minSpan = (clip: Clip): Micros => Math.ceil(MIN_CLIP * clip.speed);

/**
 * How long clip `i` and the next overlap: clip i's transition, at most half of either clip (so
 * a clip's transitions in and out never meet). 0 for a cut or the last clip.
 */
export function overlapAfter(project: Project, i: number): Micros {
  const a = project.clips[i];
  const b = project.clips[i + 1];
  if (!a?.transition || !b) return 0;
  return Math.max(0, Math.min(a.transition.duration, Math.floor(clipLength(a) / 2), Math.floor(clipLength(b) / 2)));
}

/** Where each clip starts on the timeline: after the one before, less their overlap. */
export function clipStarts(project: Project): Micros[] {
  const starts: Micros[] = [];
  let t = 0;
  project.clips.forEach((c, i) => {
    starts.push(t);
    t += clipLength(c) - overlapAfter(project, i);
  });
  return starts;
}

export function projectDuration(project: Project): Micros {
  const n = project.clips.length;
  if (!n) return 0;
  return clipStarts(project)[n - 1]! + clipLength(project.clips[n - 1]!);
}

export interface Span {
  /** Where the clip starts and ends on the timeline (overlapping its neighbours' transitions). */
  start: Micros;
  end: Micros;
  /** The part that counts as this clip's: from the cut before it to the cut after it. */
  from: Micros;
  to: Micros;
}

/** Each clip's place on the timeline. A cut inside a transition is in its middle. */
export function clipSpans(project: Project): Span[] {
  const starts = clipStarts(project);
  const spans = project.clips.map((c, i) => ({ start: starts[i]!, end: starts[i]! + clipLength(c), from: starts[i]!, to: starts[i]! + clipLength(c) }));
  for (let i = 0; i + 1 < spans.length; i++) {
    const cut = spans[i + 1]!.start + Math.round(overlapAfter(project, i) / 2);
    spans[i]!.to = cut;
    spans[i + 1]!.from = cut;
  }
  return spans;
}

export interface Location {
  index: number;
  clip: Clip;
  /** Timeline time the clip starts at. */
  start: Micros;
  /** `t` minus `start`. */
  offset: Micros;
  /** The time in the clip's source that shows at `t`. */
  sourceTime: Micros;
}

function at(project: Project, index: number, start: Micros, t: Micros): Location {
  const clip = project.clips[index]!;
  return { index, clip, start, offset: t - start, sourceTime: sourceAt(clip, t - start) };
}

/**
 * The clip at timeline time `t` (inside a transition: the one on its side of the cut); null
 * before 0, at or after the end, or with no clips.
 */
export function locate(project: Project, t: Micros): Location | null {
  if (t < 0) return null;
  const spans = clipSpans(project);
  const i = spans.findIndex((s) => t < s.to);
  return i < 0 ? null : at(project, i, spans[i]!.start, t);
}

/**
 * Where the frame shown at `t` in `before` is in `after`: the same clip (by id) at the same time
 * of its source, kept inside the clip. So the picture stays when an edit moves or stretches clips
 * (a speed, a photo's length, a transition). `t` when that clip is gone or nothing showed.
 */
export function followTime(before: Project, after: Project, t: Micros): Micros {
  const was = locate(before, t);
  if (!was) return t;
  const i = after.clips.findIndex((c) => c.id === was.clip.id);
  const span = clipSpans(after)[i];
  if (i < 0 || !span) return t;
  const offset = offsetOf(after.clips[i]!, was.sourceTime);
  return Math.min(span.to - 1, Math.max(span.from, span.start + offset));
}

export interface TransitionAt {
  kind: TransitionKind;
  /** The clip going out and the one coming in, both at `t`. */
  from: Location;
  to: Location;
  /** 0..1 through the transition. */
  progress: number;
}

/** The transition playing at timeline time `t`, or null when only one clip shows. */
export function transitionAt(project: Project, t: Micros): TransitionAt | null {
  const starts = clipStarts(project);
  for (let i = 0; i + 1 < project.clips.length; i++) {
    const d = overlapAfter(project, i);
    const s = starts[i + 1]!;
    if (d > 0 && t >= s && t < s + d) {
      return { kind: project.clips[i]!.transition!.kind, from: at(project, i, starts[i]!, t), to: at(project, i + 1, s, t), progress: (t - s) / d };
    }
    if (s > t) break;
  }
  return null;
}

/** One picture of a transition: drawn over what is there with `alpha`, faded `dip` of the way to the dip colour. */
export interface TransitionLayer {
  alpha: number;
  dip: number;
}

/**
 * How the two clips of a transition show at `progress`: the outgoing one first, then the
 * incoming one over it; null: not drawn. Dissolve blends them; a dip fades the first out to the
 * colour in the first half and the second in from it in the second.
 */
export function transitionLayers(kind: TransitionKind, progress: number): { from: TransitionLayer | null; to: TransitionLayer | null } {
  const p = Math.min(1, Math.max(0, progress));
  if (kind === 'dissolve') return { from: { alpha: 1, dip: 0 }, to: p > 0 ? { alpha: p, dip: 0 } : null };
  if (p < 0.5) return { from: { alpha: 1, dip: 2 * p }, to: null };
  return { from: null, to: { alpha: 1, dip: 2 - 2 * p } };
}

/** RGB 0..1 of the colour a dip passes through. */
export const dipColor = (kind: TransitionKind): [number, number, number] => (kind === 'white' ? [1, 1, 1] : [0, 0, 0]);

/** Clip boundaries on the timeline (0, each cut, the end): what trims and the playhead snap to. */
export function cutPoints(project: Project): Micros[] {
  const spans = clipSpans(project);
  return spans.length ? [...spans.map((s) => s.from), spans[spans.length - 1]!.to] : [0];
}

function indexOf(project: Project, id: string): number {
  return project.clips.findIndex((c) => c.id === id);
}

function replaceClips(project: Project, clips: Clip[]): Project {
  return { ...project, clips };
}

/** Fades never longer than the clip together. */
function clampFades(clip: Clip): Clip {
  const len = clipLength(clip);
  const fadeIn = Math.min(Math.max(0, clip.audio.fadeIn), len);
  const fadeOut = Math.min(Math.max(0, clip.audio.fadeOut), len - fadeIn);
  if (fadeIn === clip.audio.fadeIn && fadeOut === clip.audio.fadeOut) return clip;
  return { ...clip, audio: { ...clip.audio, fadeIn, fadeOut } };
}

export function insertClip(project: Project, clip: Clip, index = project.clips.length): Project {
  const clips = [...project.clips];
  clips.splice(Math.max(0, Math.min(index, clips.length)), 0, clip);
  return replaceClips(project, clips);
}

export function removeClip(project: Project, id: string): Project {
  const i = indexOf(project, id);
  if (i < 0) return project;
  return replaceClips(project, project.clips.filter((c) => c.id !== id));
}

/** Moves a clip to position `toIndex` (in the list without it); the others close up. */
export function moveClip(project: Project, id: string, toIndex: number): Project {
  const from = indexOf(project, id);
  if (from < 0) return project;
  const clips = [...project.clips];
  const [clip] = clips.splice(from, 1);
  const to = Math.max(0, Math.min(Math.round(toIndex), clips.length));
  if (to === from) return project;
  clips.splice(to, 0, clip!);
  return replaceClips(project, clips);
}

/**
 * Where clip `id` goes when it is dragged to timeline time `t`: the index for moveClip, i.e. how
 * many of the other clips have their middle before `t`.
 */
export function reorderIndex(project: Project, id: string, t: Micros): number {
  const spans = clipSpans(project);
  let n = 0;
  project.clips.forEach((c, i) => {
    if (c.id !== id && (spans[i]!.from + spans[i]!.to) / 2 < t) n++;
  });
  return n;
}

/**
 * Splits the clip under timeline time `t` (snapped to a frame) in two. Nothing happens when `t`
 * is on a cut already or would leave a piece shorter than MIN_CLIP.
 * The first piece keeps the fade-in, the second the fade-out.
 */
export function splitAt(project: Project, t: Micros, newId: () => string): Project {
  const at = locate(project, snapToFrame(t, project.canvas.fps));
  if (!at) return project;
  const { clip, offset, sourceTime, index } = at;
  if (offset < MIN_CLIP || clipLength(clip) - offset < MIN_CLIP) return project;
  const first: Clip = { ...clip, out: sourceTime, audio: { ...clip.audio, fadeOut: 0 }, transition: null };
  const second: Clip = { ...clip, id: newId(), in: sourceTime, audio: { ...clip.audio, fadeIn: 0 } };
  const clips = [...project.clips];
  clips.splice(index, 1, clampFades(first), clampFades(second));
  return replaceClips(project, clips);
}

export type Edge = 'start' | 'end';

/**
 * Source times an edge of clip `id` may snap to while it is trimmed:
 * - the frame under `playhead` when that is in this video (trim the start or the end to it);
 * - for the end, timeline times `marks` (songs' and overlays' ends, the playhead): where the end
 *   would land on them. The clip's start stays put while it is trimmed, so only its end moves on
 *   the timeline; a photo's start edge sets its length too, so it snaps the same way.
 */
export function trimTargets(project: Project, id: string, edge: Edge, playhead: Micros, marks: readonly Micros[]): Micros[] {
  const i = indexOf(project, id);
  if (i < 0) return [];
  const clip = project.clips[i]!;
  const start = clipStarts(project)[i]!;
  const out: Micros[] = [];
  if (clip.kind === 'video') {
    const here = locate(project, playhead);
    if (here?.index === i) out.push(here.sourceTime);
    if (edge === 'start') return out;
  }
  for (const t of marks) {
    if (t <= start) continue;
    const span = Math.round((t - start) * clip.speed);
    out.push(clip.kind === 'image' && edge === 'start' ? clip.out - span : clip.in + span);
  }
  return out;
}

/**
 * Moves a clip's start or end to `sourceTime` (a time in its source), within the source and
 * leaving at least MIN_CLIP. A photo's end can be dragged freely, up to MAX_IMAGE_DURATION; its
 * start stays at 0 (dragging it changes the length instead).
 */
export function trimClip(project: Project, id: string, edge: Edge, sourceTime: Micros): Project {
  const i = indexOf(project, id);
  if (i < 0) return project;
  const clip = project.clips[i]!;
  const t = Math.round(sourceTime);
  let next: Clip;
  if (clip.kind === 'image') {
    // Both edges of a photo set its length; it always starts at 0.
    const len = edge === 'end' ? t - clip.in : clip.out - t;
    next = { ...clip, in: 0, out: Math.max(MIN_CLIP, Math.min(MAX_IMAGE_DURATION, len)) };
  } else if (edge === 'start') {
    next = { ...clip, in: Math.max(0, Math.min(t, clip.out - minSpan(clip))) };
  } else {
    const max = clip.source.duration ?? Number.POSITIVE_INFINITY;
    next = { ...clip, out: Math.min(max, Math.max(t, clip.in + minSpan(clip))) };
  }
  if (next.in === clip.in && next.out === clip.out) return project;
  const clips = [...project.clips];
  clips[i] = clampFades(next);
  return replaceClips(project, clips);
}

/** Changes one clip with `change` (which returns the new clip). Fades are clamped afterwards. */
export function updateClip(project: Project, id: string, change: (clip: Clip) => Clip): Project {
  const i = indexOf(project, id);
  if (i < 0) return project;
  const clips = [...project.clips];
  clips[i] = clampFades(change(project.clips[i]!));
  return replaceClips(project, clips);
}

/**
 * Speeds a video clip up (speed > 1) or slows it down (< 1), within MIN_SPEED..MAX_SPEED. Its
 * part of the source stays the same, so its length on the timeline changes; a clip that would get
 * shorter than MIN_CLIP is lengthened at its end where the source allows. Photos keep speed 1.
 */
export function setSpeed(project: Project, id: string, speed: number): Project {
  const clip = project.clips.find((c) => c.id === id);
  if (!clip || clip.kind !== 'video' || !Number.isFinite(speed)) return project;
  const next = Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed)) * 100) / 100;
  if (next === clip.speed) return project;
  return updateClip(project, id, (c) => {
    const changed = { ...c, speed: next };
    const max = c.source.duration ?? Number.POSITIVE_INFINITY;
    const out = Math.min(max, Math.max(c.out, c.in + minSpan(changed)));
    return { ...changed, out };
  });
}

export const setColor = (project: Project, id: string, color: Partial<ColorAdjust>): Project =>
  updateClip(project, id, (c) => ({ ...c, color: { ...c.color, ...color } }));

export const setTransform = (project: Project, id: string, transform: Partial<Transform>): Project =>
  updateClip(project, id, (c) => ({ ...c, transform: { ...c.transform, ...transform } }));

/** Turns a clip a quarter turn clockwise (or counter-clockwise with `dir` -1). */
export function rotateQuarter(project: Project, id: string, dir: 1 | -1 = 1): Project {
  return updateClip(project, id, (c) => ({
    ...c,
    transform: { ...c.transform, rotate: ((((c.transform.rotate + dir * 90) % 360) + 360) % 360) as Transform['rotate'] },
  }));
}

/** Gives every clip the colour settings of clip `fromId`. */
export function applyColorToAll(project: Project, fromId: string): Project {
  const from = project.clips.find((c) => c.id === fromId);
  if (!from) return project;
  return replaceClips(
    project,
    project.clips.map((c) => (c.id === fromId ? c : { ...c, color: { ...from.color } })),
  );
}

/** Quarter-turned size of a clip's source. */
function turnedSize(clip: Clip): { width: number; height: number } {
  const { width, height } = clip.source;
  return clip.transform.rotate === 90 || clip.transform.rotate === 270 ? { width: height, height: width } : { width, height };
}

/** The largest centred crop of `clip` with width/height `aspect`; null aspect: the whole frame. */
export function cropForAspect(clip: Clip, aspect: number | null): Transform['crop'] {
  if (!aspect || !(aspect > 0)) return { x: 0, y: 0, w: 1, h: 1 };
  const { width, height } = turnedSize(clip);
  if (width / height > aspect) {
    const w = (height * aspect) / width;
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
  }
  const h = width / aspect / height;
  return { x: 0, y: (1 - h) / 2, w: 1, h };
}

/**
 * The project's format: a canvas of width/height `aspect` with the current long edge kept
 * (even sizes). Null: the anchor clip's own shape (after its rotation and crop).
 */
export function setCanvasAspect(project: Project, aspect: number | null): Project {
  const { width, height } = project.canvas;
  const longEdge = Math.max(width, height);
  let a = aspect;
  if (!a) {
    const anchor = project.clips.find((c) => c.assetId === project.anchorAssetId) ?? project.clips[0];
    if (!anchor) return project;
    const t = turnedSize(anchor);
    a = (t.width * anchor.transform.crop.w) / (t.height * anchor.transform.crop.h);
  }
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const size = a >= 1 ? { width: even(longEdge), height: even(longEdge / a) } : { width: even(longEdge * a), height: even(longEdge) };
  if (size.width === width && size.height === height) return project;
  return { ...project, canvas: { ...project.canvas, ...size } };
}

/** Sets every video clip's own sound to `volume` (0..2): the "original sound" level. */
export function setClipsVolume(project: Project, volume: number): Project {
  const v = Math.max(0, Math.min(2, volume));
  return replaceClips(
    project,
    project.clips.map((c) => (c.kind === 'video' && c.audio.volume !== v ? { ...c, audio: { ...c.audio, volume: v } } : c)),
  );
}

const clampTransition = (t: Transition): Transition => ({
  kind: t.kind,
  duration: Math.round(Math.min(MAX_TRANSITION, Math.max(MIN_TRANSITION, t.duration))),
});

/** Sets the transition from clip `id` into the next one (null: a plain cut). */
export function setTransition(project: Project, id: string, transition: Transition | null): Project {
  const i = indexOf(project, id);
  if (i < 0) return project;
  const clips = [...project.clips];
  clips[i] = { ...clips[i]!, transition: transition && clampTransition(transition) };
  return replaceClips(project, clips);
}

/** Gives every cut the same transition (null: plain cuts everywhere). */
export function setAllTransitions(project: Project, transition: Transition | null): Project {
  const t = transition && clampTransition(transition);
  const last = project.clips.length - 1;
  return replaceClips(
    project,
    project.clips.map((c, i) => ({ ...c, transition: i < last && t ? { ...t } : null })),
  );
}
