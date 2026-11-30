// Editing operations. Each returns a new project and leaves the old one untouched, so the
// editor's undo history is just a list of projects.
import { MAX_IMAGE_DURATION, MAX_SPEED, MIN_CLIP, MIN_SPEED } from './defaults.ts';
import { snapToFrame } from './frames.ts';
import type { Clip, ColorAdjust, Micros, Project, Soundtrack, Transform } from './types.ts';

/** How long the clip plays on the timeline: its part of the source at its speed. */
export const clipLength = (clip: Clip): Micros => Math.round((clip.out - clip.in) / clip.speed);

/** The source time that shows `offset` microseconds into the clip. */
export const sourceAt = (clip: Clip, offset: Micros): Micros => clip.in + Math.round(offset * clip.speed);

/** How far into the clip source time `sourceTime` plays (the inverse of sourceAt). */
export const offsetOf = (clip: Clip, sourceTime: Micros): Micros => Math.round((sourceTime - clip.in) / clip.speed);

/** The shortest part of the source a clip may keep: MIN_CLIP on the timeline at its speed. */
const minSpan = (clip: Clip): Micros => Math.ceil(MIN_CLIP * clip.speed);

export function projectDuration(project: Project): Micros {
  return project.clips.reduce((sum, c) => sum + clipLength(c), 0);
}

/** Where each clip starts on the timeline. */
export function clipStarts(project: Project): Micros[] {
  const starts: Micros[] = [];
  let t = 0;
  for (const c of project.clips) {
    starts.push(t);
    t += clipLength(c);
  }
  return starts;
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

/** The clip playing at timeline time `t`; null before 0, at or after the end, or with no clips. */
export function locate(project: Project, t: Micros): Location | null {
  if (t < 0) return null;
  let start = 0;
  for (let index = 0; index < project.clips.length; index++) {
    const clip = project.clips[index]!;
    const len = clipLength(clip);
    if (t < start + len) {
      const offset = t - start;
      return { index, clip, start, offset, sourceTime: sourceAt(clip, offset) };
    }
    start += len;
  }
  return null;
}

/** Clip boundaries on the timeline (0, each cut, the end): what trims and the playhead snap to. */
export function cutPoints(project: Project): Micros[] {
  const starts = clipStarts(project);
  return [...starts, projectDuration(project)];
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
 * Splits the clip under timeline time `t` (snapped to a frame) in two. Nothing happens when `t`
 * is on a cut already or would leave a piece shorter than MIN_CLIP.
 * The first piece keeps the fade-in, the second the fade-out.
 */
export function splitAt(project: Project, t: Micros, newId: () => string): Project {
  const at = locate(project, snapToFrame(t, project.canvas.fps));
  if (!at) return project;
  const { clip, offset, sourceTime, index } = at;
  if (offset < MIN_CLIP || clipLength(clip) - offset < MIN_CLIP) return project;
  const first: Clip = { ...clip, out: sourceTime, audio: { ...clip.audio, fadeOut: 0 } };
  const second: Clip = { ...clip, id: newId(), in: sourceTime, audio: { ...clip.audio, fadeIn: 0 } };
  const clips = [...project.clips];
  clips.splice(index, 1, clampFades(first), clampFades(second));
  return replaceClips(project, clips);
}

export type Edge = 'start' | 'end';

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

/** The soundtrack settings a newly added song starts with. */
export const DEFAULT_SOUNDTRACK = { in: 0, volume: 1, fadeIn: 0, fadeOut: 2_000_000 } as const;

/**
 * Adds a song (or replaces the current one, keeping its volume and fades). `file` identifies
 * it: name, size in bytes, length.
 */
export function setSoundtrack(project: Project, file: { name: string; size: number; duration: Micros }): Project {
  const keep = project.soundtrack ?? DEFAULT_SOUNDTRACK;
  const duration = Math.max(0, Math.round(file.duration));
  const soundtrack: Soundtrack = {
    name: file.name,
    size: Math.max(0, Math.round(file.size)),
    duration,
    in: 0,
    volume: keep.volume,
    fadeIn: keep.fadeIn,
    fadeOut: keep.fadeOut,
  };
  return { ...project, soundtrack };
}

export const removeSoundtrack = (project: Project): Project => (project.soundtrack ? { ...project, soundtrack: null } : project);

/** Changes the soundtrack's start in the song, volume or fades (clamped to sensible values). */
export function updateSoundtrack(project: Project, change: Partial<Pick<Soundtrack, 'in' | 'volume' | 'fadeIn' | 'fadeOut'>>): Project {
  const st = project.soundtrack;
  if (!st) return project;
  const next = { ...st, ...change };
  next.in = Math.round(Math.max(0, Math.min(next.in, Math.max(0, st.duration - MIN_CLIP))));
  next.volume = Math.max(0, Math.min(2, next.volume));
  next.fadeIn = Math.round(Math.max(0, next.fadeIn));
  next.fadeOut = Math.round(Math.max(0, next.fadeOut));
  return { ...project, soundtrack: next };
}

/** Sets every video clip's own sound to `volume` (0..2): the "original sound" level. */
export function setClipsVolume(project: Project, volume: number): Project {
  const v = Math.max(0, Math.min(2, volume));
  return replaceClips(
    project,
    project.clips.map((c) => (c.kind === 'video' && c.audio.volume !== v ? { ...c, audio: { ...c.audio, volume: v } } : c)),
  );
}
