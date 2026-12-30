// The waveforms of the clips' own sound: each video's peaks, read once from Immich's playback copy
// (peaks-reader.ts) and kept in this browser (IndexedDB), so a video is read once, not on every
// visit. Reading streams the whole file (the sound is interleaved with the picture), so it runs one
// video at a time, waits while the video plays, and is left out where it would cost too much:
// files over MAX_BYTES, and connections the browser reports as metered or slow. Those clips keep
// the level line.
import { playbackUrl } from './api.ts';

/** Waveform resolution: peaks per second (the same as songs'). */
export const CLIP_PEAKS_PER_SECOND = 50;
/** The largest playback copy read for its sound. */
const MAX_BYTES = 300 * 2 ** 20;

const DB = 'immich-video-peaks';
const STORE = 'peaks';
/** Bumped when the stored format changes: older entries are read again. */
const FORMAT = 1;

interface Stored {
  format: number;
  perSecond: number;
  /** 0..255 per peak; null: the video has no sound. */
  data: Uint8Array | null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no IndexedDB'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
}

async function dbRun<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = op(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Whether the browser says this connection is metered or slow (the Network Information API, where there is one). */
function saveData(): boolean {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string; type?: string } }).connection;
  if (!c) return false;
  return !!c.saveData || c.type === 'cellular' || ['slow-2g', '2g', '3g'].includes(c.effectiveType ?? '');
}

export class ClipPeaks {
  /** The peaks of each video, by asset id (missing while unknown). */
  peaks = $state.raw<Record<string, Float32Array>>({});
  /** Videos without sound. */
  silent = $state.raw<ReadonlySet<string>>(new Set());
  #queue: string[] = [];
  /** Asked for already (read, being read, queued, or not to be read). */
  #seen = new Set<string>();
  #running = false;
  #paused = false;
  #resume: (() => void) | null = null;
  #reader: Promise<typeof import('./peaks-reader.ts')> | null = null;

  /** Holds the reading while the video plays (it competes for the network). */
  set paused(on: boolean) {
    this.#paused = on;
    if (!on) {
      this.#resume?.();
      this.#resume = null;
    }
  }

  #waitWhilePaused = (): Promise<void> => (this.#paused ? new Promise((r) => (this.#resume = r)) : Promise.resolve());

  /** Asks for the peaks of these videos (from this browser's store, else read in turn). */
  want(assetIds: readonly string[]): void {
    for (const id of assetIds) {
      if (this.#seen.has(id)) continue;
      this.#seen.add(id);
      this.#queue.push(id);
    }
    void this.#run();
  }

  async #run(): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    try {
      let id: string | undefined;
      while ((id = this.#queue.shift())) await this.#load(id);
    } finally {
      this.#running = false;
    }
  }

  async #load(id: string): Promise<void> {
    const stored = await dbRun('readonly', (s) => s.get(id) as IDBRequest<Stored | undefined>).catch(() => undefined);
    if (stored?.format === FORMAT && stored.perSecond === CLIP_PEAKS_PER_SECOND) return this.#set(id, stored.data);
    if (saveData()) return;
    await this.#waitWhilePaused();
    try {
      const { readPeaks } = await (this.#reader ??= import('./peaks-reader.ts'));
      const r = await readPeaks(playbackUrl(id), { perSecond: CLIP_PEAKS_PER_SECOND, maxBytes: MAX_BYTES, waitWhilePaused: this.#waitWhilePaused });
      if (r.kind === 'too-big') return console.info(`[immich-video] no waveform for ${id}: ${Math.round(r.bytes / 2 ** 20)} MB`);
      const data = r.kind === 'peaks' ? Uint8Array.from(r.peaks, (v) => Math.round(Math.min(1, v) * 255)) : null;
      this.#set(id, data);
      await dbRun('readwrite', (s) => s.put({ format: FORMAT, perSecond: CLIP_PEAKS_PER_SECOND, data } satisfies Stored, id)).catch(() => {});
    } catch (e) {
      console.info('[immich-video] no waveform for', id, e);
    }
  }

  #set(id: string, data: Uint8Array | null): void {
    if (data) this.peaks = { ...this.peaks, [id]: Float32Array.from(data, (v) => v / 255) };
    else this.silent = new Set([...this.silent, id]);
  }
}

export const clipPeaks = new ClipPeaks();
