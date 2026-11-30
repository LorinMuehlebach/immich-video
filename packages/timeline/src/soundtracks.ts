// Editing soundtracks: music on its own lanes under the clips. Each soundtrack has its own place
// on the timeline (it doesn't move with the clips), can be trimmed, split and faded, and may
// overlap others; the editor shows overlapping ones on separate lanes (soundtrackLanes).
import { soundtrackLength } from './audio.ts';
import { DEFAULT_SOUNDTRACK_FADE, MIN_CLIP } from './defaults.ts';
import { projectDuration } from './ops.ts';
import type { Micros, Project, Soundtrack } from './types.ts';

/** What identifies a picked audio file, as the editor read it. */
export interface SoundFile {
  name: string;
  size: number;
  duration: Micros;
}

const round = (v: number) => Math.round(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** In and out inside the file, at least MIN_CLIP (or the whole file when that is shorter); fades inside the length. */
function clampSoundtrack(st: Soundtrack): Soundtrack {
  const duration = Math.max(0, round(st.duration));
  const span = Math.min(MIN_CLIP, duration);
  const start = Math.max(0, round(st.start));
  const inp = round(clamp(st.in, 0, duration - span));
  const out = round(clamp(st.out, inp + span, duration));
  const len = out - inp;
  const fadeIn = round(clamp(st.fadeIn, 0, len));
  const fadeOut = round(clamp(st.fadeOut, 0, len - fadeIn));
  return { ...st, duration, start, in: inp, out, volume: clamp(st.volume, 0, 2), fadeIn, fadeOut };
}

function replace(project: Project, id: string, change: (st: Soundtrack) => Soundtrack): Project {
  const i = project.soundtracks.findIndex((s) => s.id === id);
  if (i < 0) return project;
  const soundtracks = [...project.soundtracks];
  soundtracks[i] = clampSoundtrack(change(project.soundtracks[i]!));
  return { ...project, soundtracks };
}

/**
 * Adds a song at timeline time `start`. It plays from the song's beginning to its end or the
 * project's, whichever comes first, and fades out over its last two seconds.
 */
export function addSoundtrack(project: Project, file: SoundFile, start: Micros, id: string): Project {
  const at = Math.max(0, round(start));
  const room = projectDuration(project) - at;
  const st = clampSoundtrack({
    id,
    name: file.name,
    size: Math.max(0, round(file.size)),
    duration: file.duration,
    start: at,
    in: 0,
    out: room > MIN_CLIP ? Math.min(file.duration, room) : file.duration,
    volume: 1,
    fadeIn: 0,
    fadeOut: DEFAULT_SOUNDTRACK_FADE,
  });
  return { ...project, soundtracks: [...project.soundtracks, st] };
}

export const removeSoundtrack = (project: Project, id: string): Project =>
  project.soundtracks.some((s) => s.id === id) ? { ...project, soundtracks: project.soundtracks.filter((s) => s.id !== id) } : project;

/**
 * Changes a soundtrack's volume, fades or start in the song (clamped). A new start in the song
 * keeps its length where the song allows: the music under it slides, the soundtrack stays put.
 */
export function updateSoundtrack(project: Project, id: string, change: Partial<Pick<Soundtrack, 'in' | 'volume' | 'fadeIn' | 'fadeOut'>>): Project {
  return replace(project, id, (st) => {
    const next = { ...st, ...change };
    if (change.in !== undefined) {
      next.in = clamp(round(change.in), 0, Math.max(0, st.duration - MIN_CLIP));
      next.out = Math.min(st.duration, next.in + soundtrackLength(st));
    }
    return next;
  });
}

/** Swaps the file under a soundtrack (place, volume and fades stay; it plays from the new song's start). */
export function replaceSoundtrackFile(project: Project, id: string, file: SoundFile): Project {
  return replace(project, id, (st) => ({
    ...st,
    name: file.name,
    size: Math.max(0, round(file.size)),
    duration: file.duration,
    in: 0,
    out: Math.min(file.duration, soundtrackLength(st)),
  }));
}

/** Moves a soundtrack to start at timeline time `start` (not before 0, and starting before the project ends). */
export function moveSoundtrack(project: Project, id: string, start: Micros): Project {
  const last = Math.max(0, projectDuration(project) - MIN_CLIP);
  return replace(project, id, (st) => ({ ...st, start: clamp(round(start), 0, last) }));
}

/**
 * Moves one edge of a soundtrack to timeline time `t`. The start edge takes the song with it (the
 * music stays where it was on the timeline, less of it plays); neither edge goes past the song's
 * own start or end, before 0, or closer than MIN_CLIP to the other edge.
 */
export function trimSoundtrack(project: Project, id: string, edge: 'start' | 'end', t: Micros): Project {
  return replace(project, id, (st) => {
    const end = st.start + soundtrackLength(st);
    if (edge === 'end') {
      const next = clamp(round(t), st.start + Math.min(MIN_CLIP, st.duration), st.start + st.duration - st.in);
      return { ...st, out: st.in + (next - st.start) };
    }
    const earliest = Math.max(0, st.start - st.in);
    const next = clamp(round(t), earliest, end - Math.min(MIN_CLIP, soundtrackLength(st)));
    return { ...st, start: next, in: st.in + (next - st.start) };
  });
}

/**
 * Splits a soundtrack at timeline time `t` into two (the second gets `newId`); nothing happens
 * closer than MIN_CLIP to either end. The fade-in stays on the first part, the fade-out on the second.
 */
export function splitSoundtrack(project: Project, id: string, t: Micros, newId: string): Project {
  const i = project.soundtracks.findIndex((s) => s.id === id);
  const st = project.soundtracks[i];
  if (!st) return project;
  const offset = round(t) - st.start;
  if (offset < MIN_CLIP || offset > soundtrackLength(st) - MIN_CLIP) return project;
  const first = clampSoundtrack({ ...st, out: st.in + offset, fadeOut: 0 });
  const second = clampSoundtrack({ ...st, id: newId, start: st.start + offset, in: st.in + offset, fadeIn: 0 });
  const soundtracks = [...project.soundtracks];
  soundtracks.splice(i, 1, first, second);
  return { ...project, soundtracks };
}

/** The soundtrack playing at timeline time `t` on top (the last added), or null. */
export function soundtrackAt(project: Project, t: Micros): Soundtrack | null {
  for (let i = project.soundtracks.length - 1; i >= 0; i--) {
    const st = project.soundtracks[i]!;
    if (t >= st.start && t < st.start + soundtrackLength(st)) return st;
  }
  return null;
}

/**
 * A lane for each soundtrack (0 = the first under the clips), so overlapping ones don't cover each
 * other. A soundtrack keeps its lane from `previous` while that lane is free there, so dragging one
 * doesn't make the others jump; `moving` (the one being dragged) gets its lane last.
 */
export function soundtrackLanes(soundtracks: readonly Soundtrack[], previous: ReadonlyMap<string, number> = new Map(), moving: string | null = null): Map<string, number> {
  const lanes: [Micros, Micros][][] = [];
  const out = new Map<string, number>();
  const free = (lane: number, a: Micros, b: Micros) => !(lanes[lane] ?? []).some(([s, e]) => a < e && s < b);
  const order = [...soundtracks].sort((x, y) => Number(x.id === moving) - Number(y.id === moving));
  // Soundtracks keeping their previous lane first, then the rest from left to right.
  const keeping = order.filter((s) => s.id !== moving && previous.has(s.id));
  const placing = order.filter((s) => !keeping.includes(s));
  const put = (st: Soundtrack, lane: number) => {
    (lanes[lane] ??= []).push([st.start, st.start + soundtrackLength(st)]);
    out.set(st.id, lane);
  };
  const rest: Soundtrack[] = [];
  for (const st of keeping) {
    const lane = previous.get(st.id)!;
    if (free(lane, st.start, st.start + soundtrackLength(st))) put(st, lane);
    else rest.push(st);
  }
  for (const st of [...rest, ...placing]) {
    const want = previous.get(st.id) ?? 0;
    let lane = want;
    if (!free(lane, st.start, st.start + soundtrackLength(st))) {
      lane = 0;
      while (!free(lane, st.start, st.start + soundtrackLength(st))) lane++;
    }
    put(st, lane);
  }
  return out;
}

/** `t` moved onto the nearest of `targets` within `tolerance`, or unchanged. */
export function snapTime(t: Micros, targets: readonly Micros[], tolerance: Micros): Micros {
  let best = t;
  let dist = tolerance;
  for (const s of targets) {
    const d = Math.abs(s - t);
    if (d <= dist) {
      dist = d;
      best = s;
    }
  }
  return best;
}
