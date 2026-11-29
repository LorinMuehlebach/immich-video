// Editing operations. Each returns a new project and leaves the old one untouched, so the
// editor's undo history is just a list of projects.
import { MAX_IMAGE_DURATION, MIN_CLIP } from './defaults.ts';
import { snapToFrame } from './frames.ts';
import type { Clip, ColorAdjust, Micros, Project, Transform } from './types.ts';

export const clipLength = (clip: Clip): Micros => clip.out - clip.in;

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
      return { index, clip, start, offset, sourceTime: clip.in + offset };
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
    next = { ...clip, in: Math.max(0, Math.min(t, clip.out - MIN_CLIP)) };
  } else {
    const max = clip.source.duration ?? Number.POSITIVE_INFINITY;
    next = { ...clip, out: Math.min(max, Math.max(t, clip.in + MIN_CLIP)) };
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
