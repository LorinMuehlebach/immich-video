// The soundtrack's audio file. Immich doesn't store audio, so the file stays on this device: in
// memory while editing and in IndexedDB, keyed by the project's anchor, so reopening the project
// in this browser finds it again. Elsewhere the editor asks for the same file (name and size).
import { SECOND, type Micros, type Soundtrack } from '@immich-video/timeline';

const DB = 'immich-video';
const STORE = 'soundtracks';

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

export class MusicFile {
  /** Object URL of the file in hand, with its name and size; null when there is none. */
  current = $state<{ url: string; name: string; size: number } | null>(null);
  #key: string;

  constructor(anchorAssetId: string) {
    this.#key = anchorAssetId;
  }

  /** The file matches the project's soundtrack (or there is no soundtrack). */
  matches(st: Soundtrack | null): boolean {
    return !st || (!!this.current && this.current.name === st.name && this.current.size === st.size);
  }

  /** The file in hand, as a Blob (for the export). */
  async blob(): Promise<Blob | null> {
    if (!this.current) return null;
    return (await fetch(this.current.url)).blob();
  }

  /** Looks for the soundtrack's file in this browser's storage. */
  async restore(st: Soundtrack | null): Promise<void> {
    if (!st || this.matches(st)) return;
    try {
      const stored = await dbGet(this.#key);
      if (stored && stored.name === st.name && stored.size === st.size) this.#hold(stored.file, stored.name, stored.size);
    } catch (e) {
      console.warn('immich-video: could not read the stored soundtrack', e);
    }
  }

  /** Takes a picked file: checks that it plays, keeps it, and returns what the project stores. */
  async use(file: File): Promise<{ name: string; size: number; duration: Micros }> {
    const url = URL.createObjectURL(file);
    let duration: Micros;
    try {
      duration = await audioDuration(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    this.#hold(file, file.name, file.size);
    // Private windows and full disks can refuse; the file still works until the page closes.
    dbPut(this.#key, { name: file.name, size: file.size, file }).catch((e) => console.warn('immich-video: could not store the soundtrack', e));
    return { name: file.name, size: file.size, duration };
  }

  #hold(file: Blob, name: string, size: number): void {
    if (this.current) URL.revokeObjectURL(this.current.url);
    this.current = { url: URL.createObjectURL(file), name, size };
  }
}
