// Frames for the filmstrip along each video clip on the timeline, decoded in the browser from
// Immich's playback copy (what the preview plays) with Mediabunny, which loads on demand; the file
// is read with range requests. Two passes, newest wishes first:
//  1. each wanted time gets the key frame at or before it: one frame decoded on its own, quick, so
//     the strip fills fast (but key frames can be 8 s apart: ffmpeg's default, Immich's transcodes);
//  2. where tiles would repeat a key frame (zoomed in further than key frames are apart), the
//     exact frames, decoded forward from that key frame, all wishes between two key frames in one
//     pass, as far as EXACT_MAX_BYTES of video reaches: reaching a frame 7 s after the key
//     frame means reading all 7 s (Immich's transcodes: a few MB; a big original far more, but
//     phone originals have key frames about every second anyway).
// Tiles show nothing (the clip's Immich thumbnail under them) until a frame is in. Small JPEGs are
// kept in memory for the session. A file that can't be read (gone, a codec the browser can't
// decode) just keeps the thumbnail.
import { SECOND, type Micros } from '@immich-video/timeline';
import { playbackUrl } from './api.ts';

/** Height of a decoded frame in pixels (the tiles are 64 CSS pixels high; 2× for sharp screens). */
const FRAME_HEIGHT = 128;
/** Wanted times are grouped into steps this long, per asset. */
const STEP: Micros = SECOND / 4;
/** Decoded frames kept at most (≈ 5 kB each); more are not decoded. */
const MAX_FRAMES = 1500;
/** The most video read past a key frame for exact frames; further ones keep the key frame. */
const EXACT_MAX_BYTES = 4 * 2 ** 20;
/** Files kept open at most (each holds a cache and a decoder); the least recently used is closed. */
const MAX_OPEN = 4;
/** Wanted, not yet looked at; the oldest are dropped (they scrolled away). */
const MAX_QUEUE = 300;

type Reader = import('./filmstrip-reader.ts').Reader;

interface AssetFrames {
  /** Open while in use (see MAX_OPEN); null: closed, opened again when needed. */
  reader: Promise<Reader | null> | null;
  /** The file can't be read here: no more tries. */
  unreadable: boolean;
  /** Step → the key frame's timestamp (µs) for that step, once known. */
  keyOf: Map<number, Micros>;
  /** Key frame timestamp → its picture (object URL). */
  urls: Map<Micros, string>;
  /** Step → its exact frame (object URL), once decoded. */
  exact: Map<number, string>;
  /** Steps asked for already. */
  asked: Set<number>;
  /** Steps whose exact frame is queued. */
  exactAsked: Set<number>;
  /** Steps of the tiles in range now (see view). */
  current: Set<number>;
}

type Job = { pass: 'key' | 'exact'; assetId: string; step: number };

const stepOf = (t: Micros) => Math.floor(t / STEP);

async function toBlob(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Blob | null> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.7));
}

export class Filmstrip {
  /** Bumped when frames arrive. */
  version = $state(0);
  #assets = new Map<string, AssetFrames>();
  #queue: Job[] = [];
  /** Assets with an open reader, least recently used first. */
  #open: string[] = [];
  /** Exact frames to decode, after every key frame wanted is in. */
  #exactQueue: Job[] = [];
  #running = false;
  #count = 0;
  #reader: Promise<typeof import('./filmstrip-reader.ts')> | null = null;
  #paused = false;

  /** Holds the decoding while the video plays (it would compete for the network and the decoder). */
  set paused(on: boolean) {
    this.#paused = on;
    if (!on) void this.#run();
  }

  /** The picture for source time `t` of `assetId`'s video, or null while it isn't there. */
  url(assetId: string, t: Micros): string | null {
    void this.version;
    const a = this.#assets.get(assetId);
    const step = stepOf(t);
    const exact = a?.exact.get(step);
    if (exact) return exact;
    const key = a?.keyOf.get(step);
    return key === undefined ? null : (a!.urls.get(key) ?? null);
  }

  /**
   * The tiles in range now: asks for their frames (see want), and decodes exact frames only for
   * these (where they would repeat a key frame); others queued are dropped.
   */
  view(tiles: readonly { assetId: string; t: Micros }[]): void {
    for (const a of this.#assets.values()) a.current.clear();
    for (const { assetId, t } of tiles) this.#asset(assetId).current.add(stepOf(t));
    this.#exactQueue = this.#exactQueue.filter((j) => {
      const a = this.#assets.get(j.assetId)!;
      if (a.current.has(j.step)) return true;
      a.exactAsked.delete(j.step);
      return false;
    });
    for (const [assetId, a] of this.#assets) this.#queueExact(assetId, a);
    for (const { assetId, t } of tiles) this.want(assetId, t);
  }

  /** Asks for the frame at source time `t` (the latest asked are decoded first). */
  want(assetId: string, t: Micros): void {
    const a = this.#asset(assetId);
    const step = stepOf(t);
    if (a.asked.has(step) || this.#count >= MAX_FRAMES) return;
    a.asked.add(step);
    this.#queue.push({ pass: 'key', assetId, step });
    for (const q of [this.#queue, this.#exactQueue]) {
      if (q.length <= MAX_QUEUE) continue;
      // Forget the oldest wishes, so they can be asked again when they come back into view.
      for (const old of q.splice(0, q.length - MAX_QUEUE)) {
        const a = this.#assets.get(old.assetId);
        a?.asked.delete(old.step);
        a?.exactAsked.delete(old.step);
      }
    }
    void this.#run();
  }

  #asset(assetId: string): AssetFrames {
    let a = this.#assets.get(assetId);
    if (!a) {
      a = { reader: null, unreadable: false, keyOf: new Map(), urls: new Map(), exact: new Map(), asked: new Set(), exactAsked: new Set(), current: new Set() };
      this.#assets.set(assetId, a);
    }
    return a;
  }

  /** `assetId`'s reader, opened when it isn't; closes the least recently used beyond MAX_OPEN. */
  async #readerOf(assetId: string, a: AssetFrames): Promise<Reader | null> {
    if (a.unreadable) return null;
    a.reader ??= this.#openFile(assetId);
    this.#open = [...this.#open.filter((id) => id !== assetId), assetId];
    while (this.#open.length > MAX_OPEN) {
      const old = this.#assets.get(this.#open.shift()!);
      const closing = old?.reader;
      if (old) old.reader = null;
      void closing?.then((r) => r?.dispose());
    }
    const reader = await a.reader;
    if (!reader) a.unreadable = true;
    return reader;
  }

  async #openFile(assetId: string): Promise<Reader | null> {
    try {
      const { openReader } = await (this.#reader ??= import('./filmstrip-reader.ts'));
      return await openReader(playbackUrl(assetId), FRAME_HEIGHT);
    } catch (e) {
      console.info('[immich-video filmstrip] can’t read', assetId, e);
      return null;
    }
  }

  async #run(): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    try {
      let job: Job | undefined;
      while (!this.#paused && (job = this.#queue.pop() ?? this.#exactQueue.pop())) {
        const a = this.#assets.get(job.assetId)!;
        const reader = await this.#readerOf(job.assetId, a);
        if (!reader) continue;
        try {
          if (job.pass === 'key') await this.#key(a, reader, job);
          else await this.#exact(a, reader, job);
        } catch (e) {
          console.info('[immich-video filmstrip] frame failed', job.assetId, e);
        }
      }
    } finally {
      this.#running = false;
    }
  }

  async #picture(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<string | null> {
    const blob = await toBlob(canvas);
    if (!blob) return null;
    this.#count++;
    return URL.createObjectURL(blob);
  }

  /** Queues the exact frames of the tiles in range that would show the same key frame as another. */
  #queueExact(assetId: string, a: AssetFrames): void {
    const byKey = new Map<Micros, number[]>();
    for (const step of a.current) {
      const key = a.keyOf.get(step);
      if (key !== undefined) byKey.set(key, [...(byKey.get(key) ?? []), step]);
    }
    for (const [key, steps] of byKey) {
      if (steps.length < 2) continue;
      for (const step of steps) {
        if (step * STEP - key < STEP || a.exact.has(step) || a.exactAsked.has(step)) continue;
        a.exactAsked.add(step);
        this.#exactQueue.push({ pass: 'exact', assetId, step });
      }
    }
  }

  /** Pass 1: the key frame at or before the step; then exact frames where tiles would repeat it. */
  async #key(a: AssetFrames, reader: Reader, job: Job): Promise<void> {
    const key = Math.round(((await reader.keyAt((job.step * STEP) / SECOND)) ?? 0) * SECOND);
    if (!a.urls.has(key) && this.#count < MAX_FRAMES) {
      const [picture] = await reader.frames(key / SECOND, [key / SECOND]);
      const url = picture && (await this.#picture(picture));
      if (!url) return;
      a.urls.set(key, url);
    }
    a.keyOf.set(job.step, key);
    this.version++;
    this.#queueExact(job.assetId, a);
  }

  /** Pass 2: the exact frames of this step and of every other wished step after the same key frame, in one forward pass. */
  async #exact(a: AssetFrames, reader: Reader, job: Job): Promise<void> {
    const key = a.keyOf.get(job.step);
    if (key === undefined || a.exact.has(job.step)) return;
    const same = this.#exactQueue.filter((j) => j.assetId === job.assetId && a.keyOf.get(j.step) === key);
    this.#exactQueue = this.#exactQueue.filter((j) => !same.includes(j));
    const steps = [...new Set([job.step, ...same.map((j) => j.step)])].filter((s) => !a.exact.has(s)).sort((x, y) => x - y);
    const pictures = await reader.frames(key / SECOND, steps.map((s) => (s * STEP) / SECOND), EXACT_MAX_BYTES);
    for (const [i, picture] of pictures.entries()) {
      if (!picture || this.#count >= MAX_FRAMES) continue;
      const url = await this.#picture(picture);
      if (url) a.exact.set(steps[i]!, url);
    }
    this.version++;
  }
}

export const filmstrip = new Filmstrip();
