// The project as stored in Immich: a JSON object in the anchor asset's metadata. Whatever comes
// back is checked and clamped here, so a hand-edited or older value can't break the editor.
import { DEFAULT_AUDIO, IDENTITY_TRANSFORM, MAX_IMAGE_DURATION, MAX_SPEED, MAX_TRANSITION, MIN_CLIP, MIN_SPEED, MIN_TRANSITION, canvasSize } from './defaults.ts';
import { clipLength, projectDuration } from './ops.ts';
import { parseColor } from './color.ts';
import { parseOverlays } from './overlays.ts';
import { DEFAULT_FPS } from './frames.ts';
import { PROJECT_VERSION, type AudioAdjust, type Canvas, type Clip, type Crop, type Project, type Rotation, type Soundtrack, type Transform, type Transition } from './types.ts';

/** Metadata key on the anchor asset holding the project. */
export const PROJECT_KEY = 'immich-video.project';
/** Metadata key on a rendered video: which project it came from. */
export const RENDER_KEY = 'immich-video.render';

export interface RenderLink {
  anchorAssetId: string;
  /** When the render was made (ISO time), to tell whether the project changed since. */
  renderedAt: string;
  app: 'immich-video';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, fallback: number, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const int = (v: unknown, fallback: number, min: number, max: number): number => Math.round(num(v, fallback, min, max));

function parseCrop(v: unknown): Crop {
  if (!isObj(v)) return { ...IDENTITY_TRANSFORM.crop };
  const x = num(v.x, 0, 0, 1);
  const y = num(v.y, 0, 0, 1);
  // At least 1 % of the frame, and inside it.
  const w = num(v.w, 1, 0.01, 1 - x);
  const h = num(v.h, 1, 0.01, 1 - y);
  if (w < 0.01 || h < 0.01) return { ...IDENTITY_TRANSFORM.crop };
  return { x, y, w, h };
}

function parseTransform(v: unknown): Transform {
  if (!isObj(v)) return { ...IDENTITY_TRANSFORM, crop: { ...IDENTITY_TRANSFORM.crop } };
  const rotate = ([0, 90, 180, 270] as const).includes(v.rotate as Rotation) ? (v.rotate as Rotation) : 0;
  return { crop: parseCrop(v.crop), rotate, straighten: num(v.straighten, 0, -45, 45), flipH: v.flipH === true };
}

function parseTransition(v: unknown): Transition | null {
  if (!isObj(v) || !(['dissolve', 'black', 'white'] as const).includes(v.kind as Transition['kind'])) return null;
  return { kind: v.kind as Transition['kind'], duration: int(v.duration, MIN_TRANSITION, MIN_TRANSITION, MAX_TRANSITION) };
}

function parseAudio(v: unknown): AudioAdjust {
  if (!isObj(v)) return { ...DEFAULT_AUDIO };
  return {
    volume: num(v.volume, 1, 0, 2),
    muted: v.muted === true,
    fadeIn: int(v.fadeIn, 0, 0, Number.MAX_SAFE_INTEGER),
    fadeOut: int(v.fadeOut, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

function parseClip(v: unknown): Clip | null {
  if (!isObj(v) || typeof v.id !== 'string' || !v.id || typeof v.assetId !== 'string' || !UUID.test(v.assetId)) return null;
  const kind = v.kind === 'image' ? 'image' : v.kind === 'video' ? 'video' : null;
  if (!kind) return null;
  const src = isObj(v.source) ? v.source : {};
  const duration = kind === 'video' ? int(src.duration, 0, 0, Number.MAX_SAFE_INTEGER) : null;
  if (duration !== null && duration < MIN_CLIP) return null;
  const source = { duration, width: int(src.width, 1920, 1, 16384), height: int(src.height, 1080, 1, 16384) };
  // Projects from before speeds existed have none: normal speed.
  const speed = kind === 'video' ? num(v.speed, 1, MIN_SPEED, MAX_SPEED) : 1;
  let start: number;
  let end: number;
  if (kind === 'image') {
    start = 0;
    end = int(v.out, MIN_CLIP, MIN_CLIP, MAX_IMAGE_DURATION);
  } else {
    // At least MIN_CLIP on the timeline, or the whole source when that is shorter.
    const span = Math.min(duration!, Math.ceil(MIN_CLIP * speed));
    start = int(v.in, 0, 0, duration! - span);
    end = int(v.out, duration!, start + span, duration!);
  }
  const audio = parseAudio(v.audio);
  const clip: Clip = {
    id: v.id,
    assetId: v.assetId.toLowerCase(),
    kind,
    source,
    in: start,
    out: end,
    speed,
    transform: parseTransform(v.transform),
    color: parseColor(v.color),
    audio,
    // Projects from before transitions have plain cuts.
    transition: parseTransition(v.transition),
  };
  const len = clipLength(clip);
  audio.fadeIn = Math.min(audio.fadeIn, len);
  audio.fadeOut = Math.min(audio.fadeOut, len - audio.fadeIn);
  return clip;
}

function parseCanvas(v: unknown): Canvas {
  const o = isObj(v) ? v : {};
  const size = canvasSize(int(o.width, 1920, 2, 7680), int(o.height, 1080, 2, 7680), 7680);
  // A frame rate is taken as a whole or not at all (1..240 fps from whole numbers).
  const fps = isObj(o.fps) ? o.fps : {};
  const valid =
    Number.isInteger(fps.num) && Number.isInteger(fps.den) && (fps.num as number) > 0 && (fps.den as number) > 0 &&
    (fps.num as number) / (fps.den as number) >= 1 && (fps.num as number) / (fps.den as number) <= 240;
  return { ...size, fps: valid ? { num: fps.num as number, den: fps.den as number } : { ...DEFAULT_FPS } };
}

function parseSoundtrack(v: unknown, id: string): Soundtrack | null {
  if (!isObj(v) || typeof v.name !== 'string' || !v.name) return null;
  const duration = int(v.duration, 0, 0, Number.MAX_SAFE_INTEGER);
  if (duration < MIN_CLIP) return null;
  const start = int(v.in, 0, 0, duration - MIN_CLIP);
  const out = int(v.out, duration, start + MIN_CLIP, duration);
  const len = out - start;
  const fadeIn = int(v.fadeIn, 0, 0, len);
  return {
    id: typeof v.id === 'string' && v.id ? v.id.slice(0, 64) : id,
    name: v.name.slice(0, 255),
    size: int(v.size, 0, 0, Number.MAX_SAFE_INTEGER),
    duration,
    start: int(v.start, 0, 0, Number.MAX_SAFE_INTEGER),
    in: start,
    out,
    volume: num(v.volume, 1, 0, 2),
    fadeIn,
    fadeOut: int(v.fadeOut, 0, 0, len - fadeIn),
  };
}

/**
 * The soundtracks. Projects from before several soundtracks had one `soundtrack` playing from the
 * project's start to its end (or the song's): it becomes one soundtrack placed the same way.
 */
function parseSoundtracks(value: Obj, clips: Clip[]): Soundtrack[] {
  const out: Soundtrack[] = [];
  const seen = new Set<string>();
  if (Array.isArray(value.soundtracks)) {
    value.soundtracks.forEach((raw, i) => {
      const st = parseSoundtrack(raw, `s${i + 1}`);
      if (!st || seen.has(st.id)) return;
      seen.add(st.id);
      out.push(st);
    });
  } else if (isObj(value.soundtrack)) {
    const st = parseSoundtrack({ ...value.soundtrack, start: 0, out: undefined }, 'soundtrack');
    if (st) {
      const end = Math.max(st.in + MIN_CLIP, Math.min(st.duration, st.in + projectDuration({ clips } as Project)));
      const fadeIn = Math.min(st.fadeIn, end - st.in);
      out.push({ ...st, out: end, fadeIn, fadeOut: Math.min(st.fadeOut, end - st.in - fadeIn) });
    }
  }
  return out;
}

/** The stored project, checked; null when it isn't one this version can read. */
export function parseProject(value: unknown): Project | null {
  if (!isObj(value) || value.version !== PROJECT_VERSION) return null;
  if (typeof value.anchorAssetId !== 'string' || !UUID.test(value.anchorAssetId)) return null;
  const seen = new Set<string>();
  const clips: Clip[] = [];
  for (const raw of Array.isArray(value.clips) ? value.clips : []) {
    const clip = parseClip(raw);
    if (!clip || seen.has(clip.id)) continue;
    seen.add(clip.id);
    clips.push(clip);
  }
  return {
    version: PROJECT_VERSION,
    anchorAssetId: value.anchorAssetId.toLowerCase(),
    canvas: parseCanvas(value.canvas),
    clips,
    // Projects from before soundtracks have none.
    soundtracks: parseSoundtracks(value, clips),
    // Projects from before overlays have none.
    overlays: parseOverlays(value.overlays),
  };
}

/**
 * The value to store (a plain JSON object; Immich's metadata values must be objects). `revision`:
 * an id new on every save, to tell whether the stored project changed since it was read.
 */
export function toStored(project: Project, revision?: string): Record<string, unknown> {
  const value = JSON.parse(JSON.stringify(project)) as Record<string, unknown>;
  if (revision) value.revision = revision;
  return value;
}

/** What an anchor's metadata holds under PROJECT_KEY. */
export type StoredRead =
  | { kind: 'none' }
  | { kind: 'project'; project: Project; revision: string | null }
  /**
   * There is a project, but this version can't read it: saved by a newer editor ('newer'), or
   * damaged. It must never be overwritten by a new one.
   */
  | { kind: 'unreadable'; reason: 'newer' | 'damaged' };

/** Reads a stored value (undefined: the key isn't there). */
export function readStored(value: unknown): StoredRead {
  if (value === undefined || value === null) return { kind: 'none' };
  const project = parseProject(value);
  if (project) return { kind: 'project', project, revision: isObj(value) && typeof value.revision === 'string' ? value.revision : null };
  const version = isObj(value) ? value.version : undefined;
  return { kind: 'unreadable', reason: typeof version === 'number' && version > PROJECT_VERSION ? 'newer' : 'damaged' };
}

/** The stored project's revision (null: none, or from before revisions). */
export const storedRevision = (read: StoredRead): string | null => (read.kind === 'project' ? read.revision : null);

/**
 * Whether saving over `now` (what is stored at the moment) would replace changes made since the
 * editor read `base` (the revision it read or last saved; null for a project that wasn't stored).
 * 'unreadable': never overwrite.
 */
export function saveConflict(base: { exists: boolean; revision: string | null }, now: StoredRead): 'none' | 'changed' | 'unreadable' {
  if (now.kind === 'unreadable') return 'unreadable';
  if (now.kind === 'none') return 'none';
  if (!base.exists) return 'changed';
  return now.revision === base.revision ? 'none' : 'changed';
}

export function parseRenderLink(value: unknown): RenderLink | null {
  if (!isObj(value) || value.app !== 'immich-video') return null;
  if (typeof value.anchorAssetId !== 'string' || !UUID.test(value.anchorAssetId)) return null;
  return { anchorAssetId: value.anchorAssetId.toLowerCase(), renderedAt: typeof value.renderedAt === 'string' ? value.renderedAt : '', app: 'immich-video' };
}

/** Every asset the project uses (the anchor first, then its clips' and photo overlays'), once each: for "missing" checks. */
export function projectAssetIds(project: Project): string[] {
  const images = project.overlays.flatMap((o) => (o.kind === 'image' ? [o.assetId] : []));
  return [...new Set([project.anchorAssetId, ...project.clips.map((c) => c.assetId), ...images])];
}
