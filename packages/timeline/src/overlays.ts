// Overlays: text and pictures over the video (titles, captions, stickers, a logo). Each has its own
// place on the timeline like a soundtrack (it doesn't move with the clips) and may overlap others;
// the editor shows them on lanes above the clips (overlayLanes). They are drawn after the clips, in
// the project's order (the last on top), at overlayStateAt's opacity, offset and scale, the same in
// the preview and the export.
import { MIN_CLIP } from './defaults.ts';
import { spanLanes } from './lanes.ts';
import { projectDuration } from './ops.ts';
import {
  SECOND,
  type ImageOverlay,
  type Micros,
  type Overlay,
  type OverlayAnim,
  type OverlayAnimKind,
  type OverlayFont,
  type Project,
  type TextAlign,
  type TextOverlay,
  type TextStyle,
} from './types.ts';

/** How long a stored overlay without an end shows. */
export const DEFAULT_OVERLAY_DURATION: Micros = 3 * SECOND;
/** The in and out animation a new overlay gets, and the longest one. */
export const DEFAULT_OVERLAY_ANIM: Micros = 300_000;
export const MAX_OVERLAY_ANIM: Micros = 2 * SECOND;
/** Size range, as a fraction of the canvas's short edge. */
export const MIN_OVERLAY_SIZE = 0.01;
export const MAX_OVERLAY_SIZE = 2;
/** What a new text overlay's font size and a new image's width are (fraction of the short edge). */
export const DEFAULT_TEXT_SIZE = 0.08;
export const DEFAULT_IMAGE_SIZE = 0.4;
export const MAX_TEXT_LENGTH = 500;

export const OVERLAY_FONTS: readonly OverlayFont[] = ['sans', 'condensed', 'serif', 'hand', 'heavy'];
export const TEXT_STYLES: readonly TextStyle[] = ['plain', 'outline', 'shadow', 'box'];
export const TEXT_ALIGNS: readonly TextAlign[] = ['left', 'center', 'right'];
export const OVERLAY_ANIMS: readonly OverlayAnimKind[] = ['none', 'fade', 'pop', 'slide'];
/** How far `slide` moves, as a fraction of the canvas's height. */
export const SLIDE_DISTANCE = 0.08;
/** The size `pop` starts from. */
export const POP_FROM = 0.6;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLOR = /^#[0-9a-f]{6}$/i;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, fallback: number, lo: number, hi: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
const int = (v: unknown, fallback: number, lo: number, hi: number): number => Math.round(num(v, fallback, lo, hi));
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);
const color = (v: unknown, fallback: string): string => (typeof v === 'string' && COLOR.test(v) ? v.toLowerCase() : fallback);

/** Degrees into -180..180 (180 rather than -180). */
function angle(v: unknown): number {
  const a = num(v, 0, -1e6, 1e6) % 360;
  const r = a > 180 ? a - 360 : a <= -180 ? a + 360 : a;
  return r === 0 ? 0 : r; // no -0
}

function parseAnim(v: unknown, room: Micros): OverlayAnim {
  const o = isObj(v) ? v : {};
  const kind = oneOf(o.kind, OVERLAY_ANIMS, 'none');
  return { kind, duration: kind === 'none' ? 0 : int(o.duration, DEFAULT_OVERLAY_ANIM, 0, Math.min(MAX_OVERLAY_ANIM, room)) };
}

/**
 * An overlay checked and clamped (stored values, and every edit): at least MIN_CLIP long, its
 * centre on the canvas, the in and out animations fitting its length (the in animation first).
 * Null when it can't be one (no id, unknown kind, an image without an asset).
 */
export function parseOverlay(v: unknown): Overlay | null {
  if (!isObj(v) || typeof v.id !== 'string' || !v.id) return null;
  const start = int(v.start, 0, 0, Number.MAX_SAFE_INTEGER);
  const end = int(v.end, start + DEFAULT_OVERLAY_DURATION, start + MIN_CLIP, Number.MAX_SAFE_INTEGER);
  const inAnim = parseAnim(v.in, end - start);
  const base = {
    id: v.id.slice(0, 64),
    start,
    end,
    x: num(v.x, 0.5, 0, 1),
    y: num(v.y, 0.5, 0, 1),
    rotate: angle(v.rotate),
    opacity: num(v.opacity, 1, 0, 1),
    in: inAnim,
    out: parseAnim(v.out, end - start - inAnim.duration),
  };
  if (v.kind === 'text') {
    const text: TextOverlay = {
      ...base,
      kind: 'text',
      size: num(v.size, DEFAULT_TEXT_SIZE, MIN_OVERLAY_SIZE, MAX_OVERLAY_SIZE),
      text: typeof v.text === 'string' ? v.text.slice(0, MAX_TEXT_LENGTH) : '',
      font: oneOf(v.font, OVERLAY_FONTS, 'sans'),
      color: color(v.color, '#ffffff'),
      style: oneOf(v.style, TEXT_STYLES, 'plain'),
      accent: color(v.accent, '#000000'),
      align: oneOf(v.align, TEXT_ALIGNS, 'center'),
    };
    return text;
  }
  if (v.kind === 'image' && typeof v.assetId === 'string' && UUID.test(v.assetId)) {
    const image: ImageOverlay = {
      ...base,
      kind: 'image',
      size: num(v.size, DEFAULT_IMAGE_SIZE, MIN_OVERLAY_SIZE, MAX_OVERLAY_SIZE),
      assetId: v.assetId.toLowerCase(),
      width: int(v.width, 1, 1, 16384),
      height: int(v.height, 1, 1, 16384),
    };
    return image;
  }
  return null;
}

/** The stored overlays, checked; broken ones and repeated ids are dropped. */
export function parseOverlays(v: unknown): Overlay[] {
  const out: Overlay[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(v) ? v : []) {
    const o = parseOverlay(raw);
    if (!o || seen.has(o.id)) continue;
    seen.add(o.id);
    out.push(o);
  }
  return out;
}

function replace(project: Project, id: string, change: (o: Overlay) => Overlay): Project {
  const i = project.overlays.findIndex((o) => o.id === id);
  if (i < 0) return project;
  const next = parseOverlay(change(project.overlays[i]!));
  if (!next) return project;
  const overlays = [...project.overlays];
  overlays[i] = next;
  return { ...project, overlays };
}

/** When a new overlay shows; by default the whole video. */
export interface OverlaySpan {
  start?: Micros;
  end?: Micros;
}

/** A new overlay's span: `span` within the project (at least MIN_CLIP), the whole project by default. */
function newSpan(project: Project, span: OverlaySpan): { start: Micros; end: Micros } {
  const duration = projectDuration(project);
  const start = clamp(Math.round(span.start ?? 0), 0, Math.max(0, duration - MIN_CLIP));
  const end = clamp(Math.round(span.end ?? duration), start + MIN_CLIP, Math.max(start + MIN_CLIP, duration));
  return { start, end };
}

const fade = (): OverlayAnim => ({ kind: 'fade', duration: DEFAULT_OVERLAY_ANIM });

function add(project: Project, raw: Obj): Project {
  const o = parseOverlay(raw);
  return o ? { ...project, overlays: [...project.overlays, o] } : project;
}

/** Heights a new overlay tries, in turn: the middle, then just under and over it, and further out. */
const FREE_YS = [0.5, 0.62, 0.38, 0.74, 0.26, 0.86, 0.14];

/**
 * The first of FREE_YS where nothing else shows during [start, end) near the middle column, so a
 * new overlay doesn't land on top of another; the middle when all are taken.
 */
export function freeY(project: Project, start: Micros, end: Micros): number {
  const near = project.overlays.filter((o) => o.start < end && start < o.end && Math.abs(o.x - 0.5) < 0.3);
  return FREE_YS.find((y) => near.every((o) => Math.abs(o.y - y) >= 0.08)) ?? 0.5;
}

/**
 * Adds a text over the whole video (or `span`), in the middle of the picture (or above or below
 * texts already there), on top of the others.
 */
export function addTextOverlay(project: Project, id: string, text = 'Text', span: OverlaySpan = {}): Project {
  const sp = newSpan(project, span);
  return add(project, {
    id,
    kind: 'text',
    ...sp,
    x: 0.5,
    y: freeY(project, sp.start, sp.end),
    size: DEFAULT_TEXT_SIZE,
    rotate: 0,
    opacity: 1,
    in: fade(),
    out: fade(),
    text,
    font: 'sans',
    color: '#ffffff',
    style: 'shadow',
    accent: '#000000',
    align: 'center',
  } satisfies TextOverlay);
}

/** What an image overlay is made from: an Immich photo as the editor read it. */
export interface OverlayImage {
  assetId: string;
  width: number;
  height: number;
}

/** Adds an Immich photo over the whole video (or `span`), in the middle of the picture (or above or below overlays already there), on top of the others. */
export function addImageOverlay(project: Project, image: OverlayImage, id: string, span: OverlaySpan = {}): Project {
  const sp = newSpan(project, span);
  return add(project, {
    id,
    kind: 'image',
    ...sp,
    x: 0.5,
    y: freeY(project, sp.start, sp.end),
    size: DEFAULT_IMAGE_SIZE,
    rotate: 0,
    opacity: 1,
    in: fade(),
    out: fade(),
    assetId: image.assetId,
    width: image.width,
    height: image.height,
  } satisfies ImageOverlay);
}

export const removeOverlay = (project: Project, id: string): Project =>
  project.overlays.some((o) => o.id === id) ? { ...project, overlays: project.overlays.filter((o) => o.id !== id) } : project;

type Editable<T> = Partial<Omit<T, 'id' | 'kind' | 'start' | 'end'>>;
/** What updateOverlay may change: a text's or an image's own settings (place in time has its own ops). */
export type OverlayChange = Editable<TextOverlay> | Editable<ImageOverlay>;

/** Changes an overlay's settings (clamped). Settings of the other kind are ignored. */
export const updateOverlay = (project: Project, id: string, change: OverlayChange): Project =>
  replace(project, id, (o) => ({ ...o, ...change, id: o.id, kind: o.kind, start: o.start, end: o.end }) as Overlay);

/** Moves an overlay to start at timeline time `start`, keeping its length (not before 0, and starting before the project ends). */
export function moveOverlay(project: Project, id: string, start: Micros): Project {
  const last = Math.max(0, projectDuration(project) - MIN_CLIP);
  return replace(project, id, (o) => {
    const s = clamp(Math.round(start), 0, last);
    return { ...o, start: s, end: s + (o.end - o.start) };
  });
}

/**
 * Moves one edge of an overlay to timeline time `t`: not before 0, not past the project's end
 * (unless it already reaches further), never closer than MIN_CLIP to the other edge.
 */
export function trimOverlay(project: Project, id: string, edge: 'start' | 'end', t: Micros): Project {
  return replace(project, id, (o) => {
    if (edge === 'start') return { ...o, start: clamp(Math.round(t), 0, o.end - MIN_CLIP) };
    const latest = Math.max(o.end, projectDuration(project));
    return { ...o, end: clamp(Math.round(t), o.start + MIN_CLIP, latest) };
  });
}

/**
 * Splits an overlay at timeline time `t` into two (the second gets `newId`); nothing happens
 * closer than MIN_CLIP to either end. The in animation stays on the first part, the out animation
 * goes with the second.
 */
export function splitOverlay(project: Project, id: string, t: Micros, newId: string): Project {
  const i = project.overlays.findIndex((o) => o.id === id);
  const o = project.overlays[i];
  const at = Math.round(t);
  if (!o || at < o.start + MIN_CLIP || at > o.end - MIN_CLIP) return project;
  const none: OverlayAnim = { kind: 'none', duration: 0 };
  const first = parseOverlay({ ...o, end: at, out: none });
  const second = parseOverlay({ ...o, id: newId, start: at, in: none });
  if (!first || !second) return project;
  const overlays = [...project.overlays];
  overlays.splice(i, 1, first, second);
  return { ...project, overlays };
}

/** A copy of an overlay right above it, nudged down and right so both can be seen. */
export function duplicateOverlay(project: Project, id: string, newId: string): Project {
  const i = project.overlays.findIndex((o) => o.id === id);
  const o = project.overlays[i];
  const copy = o && parseOverlay({ ...o, id: newId, x: o.x + 0.03, y: o.y + 0.03 });
  if (!copy) return project;
  const overlays = [...project.overlays];
  overlays.splice(i + 1, 0, copy);
  return { ...project, overlays };
}

/** Puts an overlay on top of the others (`front`) or under them (`back`). */
export function arrangeOverlay(project: Project, id: string, to: 'front' | 'back'): Project {
  const o = project.overlays.find((x) => x.id === id);
  if (!o) return project;
  const rest = project.overlays.filter((x) => x !== o);
  const overlays = to === 'front' ? [...rest, o] : [o, ...rest];
  return overlays.every((x, k) => x === project.overlays[k]) ? project : { ...project, overlays };
}

/**
 * `after` (an edit of `before`) with the overlays that reached the end of the video in `before`
 * still reaching it: when the clips get longer or shorter, a title over the whole video stays over
 * the whole video. An overlay whose end the edit itself changed is left as it is, and one never
 * gets shorter than MIN_CLIP.
 */
export function followProjectEnd(before: Project, after: Project): Project {
  const was = projectDuration(before);
  const now = projectDuration(after);
  if (was === now || !after.overlays.length) return after;
  const ended = new Map(before.overlays.filter((o) => o.end === was).map((o) => [o.id, o]));
  let changed = false;
  const overlays = after.overlays.map((o) => {
    if (ended.get(o.id)?.end !== o.end) return o;
    const next = parseOverlay({ ...o, end: Math.max(now, o.start + MIN_CLIP) });
    if (!next || next.end === o.end) return o;
    changed = true;
    return next;
  });
  return changed ? { ...after, overlays } : after;
}

/** How an overlay is drawn at a moment, on top of its own settings. */
export interface OverlayState {
  /** Its opacity × the animations', 0..1. */
  opacity: number;
  /** Offset of its centre, as a fraction of the canvas's height (positive: down). */
  dy: number;
  /** × its size. */
  scale: number;
}

const easeOut = (p: number) => 1 - (1 - p) ** 3;
/** Overshoots a little before settling (for `pop`). */
function easeOutBack(p: number): number {
  const c1 = 1.70158;
  return 1 + (c1 + 1) * (p - 1) ** 3 + c1 * (p - 1) ** 2;
}

/** Applies an animation `p` of the way in (0: not yet shown, 1: fully there). */
function animate(state: OverlayState, kind: OverlayAnimKind, p: number): void {
  if (kind === 'none' || p >= 1) return;
  const e = easeOut(p);
  if (kind === 'fade') state.opacity *= e;
  else if (kind === 'slide') {
    state.opacity *= e;
    state.dy += (1 - e) * SLIDE_DISTANCE;
  } else {
    state.opacity *= Math.min(1, p * 3);
    state.scale *= POP_FROM + (1 - POP_FROM) * easeOutBack(p);
  }
}

/** How an overlay is drawn at timeline time `t`, or null when it isn't showing then. */
export function overlayStateAt(o: Overlay, t: Micros): OverlayState | null {
  if (t < o.start || t >= o.end) return null;
  const state: OverlayState = { opacity: o.opacity, dy: 0, scale: 1 };
  if (o.in.duration > 0) animate(state, o.in.kind, (t - o.start) / o.in.duration);
  if (o.out.duration > 0) animate(state, o.out.kind, (o.end - t) / o.out.duration);
  return state;
}

/** The overlays showing at timeline time `t`, bottom first, with how each is drawn. */
export function overlaysAt(project: Project, t: Micros): { overlay: Overlay; state: OverlayState }[] {
  const out: { overlay: Overlay; state: OverlayState }[] = [];
  for (const overlay of project.overlays) {
    const state = overlayStateAt(overlay, t);
    if (state && state.opacity > 0) out.push({ overlay, state });
  }
  return out;
}

/** A lane for each overlay (0 = the one right above the clips); see spanLanes. */
export const overlayLanes = (overlays: readonly Overlay[], previous?: ReadonlyMap<string, number>, moving: string | null = null): Map<string, number> =>
  spanLanes(overlays, previous, moving);

/** The Immich photos the overlays use, once each. */
export const overlayAssetIds = (project: Project): string[] =>
  [...new Set(project.overlays.flatMap((o) => (o.kind === 'image' ? [o.assetId] : [])))];
