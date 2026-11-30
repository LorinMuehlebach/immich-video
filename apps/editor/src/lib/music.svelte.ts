// The soundtracks' audio files. Immich doesn't store audio, so the files stay on this device: in
// memory while editing and in IndexedDB, keyed by the file's name and size (soundtrackFileKey), so
// reopening a project in this browser finds them again. Elsewhere the editor asks for the same
// file (name and size). Each file's waveform is read once for the timeline.
import { SECOND, soundtrackFileKey, type Micros, type Soundtrack, type SoundFile } from '@immich-video/timeline';

const DB = 'immich-video';
const STORE = 'soundtracks';
/** Waveform resolution: peaks per second. */
export const PEAKS_PER_SECOND = 50;

interface Stored {
  name: string;
  size: number;
  file: Blob;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGet(key: string): Promise<Stored | null> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).get(key);
      req.onsuccess = () => resolve((req.result as Stored | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function dbPut(key: string, value: Stored): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** The length of an audio file, read by the browser's own decoder. */
function audioDuration(url: string): Promise<Micros> {
  return new Promise((resolve, reject) => {
    const a = new Audio();
    a.preload = 'metadata';
    a.onloadedmetadata = () => (Number.isFinite(a.duration) ? resolve(Math.round(a.duration * SECOND)) : reject(new Error('unknown length')));
    a.onerror = () => reject(new Error('This file can’t be played in this browser.'));
    a.src = url;
  });
}

/**
 * The loudest sample in each 1/PEAKS_PER_SECOND s of the file, 0..1, over all channels. Decoded
 * at a low sample rate to keep the memory small on phones.
 */
async function readPeaks(file: Blob): Promise<Float32Array> {
  const rate = 8000;
  const ctx = new OfflineAudioContext(1, 1, rate);
  const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
  const per = Math.max(1, Math.round(buffer.sampleRate / PEAKS_PER_SECOND));
  const peaks = new Float32Array(Math.ceil(buffer.length / per));
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i]!);
      const k = (i / per) | 0;
      if (v > peaks[k]!) peaks[k] = v;
    }
  }
  return peaks;
}

interface Held {
  url: string;
  name: string;
  size: number;
  file: Blob;
}

export class MusicFiles {
  /** The files at hand, by soundtrackFileKey. */
  files = $state<Record<string, Held>>({});
  /** Their waveforms, by soundtrackFileKey (missing while being read, or when it can't be). */
  peaks = $state<Record<string, Float32Array>>({});
  /** Where projects from before several soundtracks kept their one file: under the anchor's id. */
  #legacyKey: string;

  constructor(anchorAssetId: string) {
    this.#legacyKey = anchorAssetId;
  }

  /** The soundtrack's file is at hand. */
  has(st: Soundtrack): boolean {
    return soundtrackFileKey(st) in this.files;
  }

  /** Object URL of the soundtrack's file, or null. */
  url(st: Soundtrack): string | null {
    return this.files[soundtrackFileKey(st)]?.url ?? null;
  }

  /** The files at hand for these soundtracks (for the export). */
  blobs(soundtracks: readonly Soundtrack[]): Map<string, Blob> {
    const out = new Map<string, Blob>();
    for (const st of soundtracks) {
      const held = this.files[soundtrackFileKey(st)];
      if (held) out.set(soundtrackFileKey(st), held.file);
    }
    return out;
  }

  /** Looks for the soundtracks' files in this browser's storage. */
  async restore(soundtracks: readonly Soundtrack[]): Promise<void> {
    for (const st of soundtracks) {
      const key = soundtrackFileKey(st);
      if (key in this.files) continue;
      try {
        const stored = (await dbGet(key)) ?? (await dbGet(this.#legacyKey));
        if (stored && stored.name === st.name && stored.size === st.size) this.#hold(stored.file, stored.name, stored.size);
      } catch (e) {
        console.warn('immich-video: could not read a stored soundtrack', e);
      }
    }
  }

  /** Takes a picked file: checks that it plays, keeps it, and returns what the project stores. */
  async use(file: File): Promise<SoundFile> {
    const url = URL.createObjectURL(file);
    let duration: Micros;
    try {
      duration = await audioDuration(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    this.#hold(file, file.name, file.size);
    // Private windows and full disks can refuse; the file still works until the page closes.
    dbPut(soundtrackFileKey(file), { name: file.name, size: file.size, file }).catch((e) => console.warn('immich-video: could not store the soundtrack', e));
    return { name: file.name, size: file.size, duration };
  }

  #hold(file: Blob, name: string, size: number): void {
    const key = soundtrackFileKey({ name, size });
    if (key in this.files) return;
    this.files = { ...this.files, [key]: { url: URL.createObjectURL(file), name, size, file } };
    readPeaks(file).then(
      (p) => (this.peaks = { ...this.peaks, [key]: p }),
      (e) => console.warn('immich-video: no waveform for', name, e),
    );
  }
}
