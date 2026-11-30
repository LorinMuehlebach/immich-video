// The custom looks of this browser: imported .cube LUTs, kept in IndexedDB (a database of their
// own). A clip names one by the table's id (see @immich-video/timeline lut.ts); without the table
// here, the clip renders without it and the Looks tab offers to import the file again. Without
// IndexedDB (private windows), LUTs are kept for this page only.
import { LUT_MAX_BYTES, lutId, lutName, parseCubeLut, type CubeLut, type LutRef } from '@immich-video/timeline';

const DB = 'immich-video-luts';
const STORE = 'luts';

interface Stored {
  id: string;
  name: string;
  size: number;
  data: Float32Array;
}

function valid(v: unknown): Stored | null {
  if (!v || typeof v !== 'object') return null;
  const x = v as Partial<Stored>;
  if (typeof x.id !== 'string' || !/^[0-9a-f]{64}$/.test(x.id) || typeof x.name !== 'string') return null;
  if (typeof x.size !== 'number' || !Number.isInteger(x.size) || x.size < 2 || x.size > 128) return null;
  if (!(x.data instanceof Float32Array) || x.data.length !== x.size ** 3 * 3) return null;
  return { id: x.id, name: x.name, size: x.size, data: x.data };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no IndexedDB'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
}

async function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = op(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? req.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    });
  } finally {
    db.close();
  }
}

class LutLibrary {
  /** The library, sorted by name. */
  list = $state<LutRef[]>([]);
  /** The tables by id (large typed arrays, so not reactive; `list` changes with it). */
  map: ReadonlyMap<string, CubeLut> = new Map();
  #loading: Promise<void> | null = null;
  /** Kept here when IndexedDB is missing or fails. */
  #memory: Map<string, Stored> | null = null;

  #use(items: Stored[]): void {
    this.map = new Map(items.map((l) => [l.id, { size: l.size, data: l.data }]));
    this.list = items.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }

  async #all(): Promise<Stored[]> {
    if (!this.#memory) {
      try {
        const all = await run('readonly', (s) => s.getAll() as IDBRequest<unknown[]>);
        return all.map(valid).filter((l): l is Stored => l !== null);
      } catch (e) {
        console.warn('immich-video: custom looks are kept for this page only', e);
        this.#memory = new Map();
      }
    }
    return [...this.#memory.values()];
  }

  /** Reads the library (once per page). */
  load(): Promise<void> {
    this.#loading ??= this.#all().then(
      (items) => this.#use(items),
      (e) => console.warn('immich-video: could not read the custom looks', e),
    );
    return this.#loading;
  }

  /** Imports a .cube file; the same table imported again keeps its first name. Throws a readable message. */
  async importFile(file: File): Promise<LutRef> {
    if (file.size > LUT_MAX_BYTES) throw new Error(`${file.name} is larger than ${LUT_MAX_BYTES / 1024 / 1024} MB.`);
    let cube: CubeLut;
    try {
      cube = parseCubeLut(await file.text());
    } catch (e) {
      throw new Error(`${file.name} is not a 3D .cube LUT: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!cube.data.every(Number.isFinite)) throw new Error(`${file.name} has values that are not numbers.`);
    await this.load();
    const id = lutId(cube);
    const have = this.list.find((l) => l.id === id);
    if (have) return have;
    const item: Stored = { id, name: lutName(file.name), size: cube.size, data: cube.data };
    if (this.#memory) this.#memory.set(id, item);
    else {
      try {
        await run('readwrite', (s) => s.put(item));
      } catch (e) {
        console.warn('immich-video: could not store the custom look; kept for this page only', e);
        this.#memory = new Map(this.#current().map((l) => [l.id, l]));
        this.#memory.set(id, item);
      }
    }
    this.#use(await this.#all());
    return { id, name: item.name };
  }

  /** Removes a LUT from this browser (clips that use it then render without it). */
  async remove(id: string): Promise<void> {
    if (this.#memory) this.#memory.delete(id);
    else await run('readwrite', (s) => s.delete(id));
    this.#use(await this.#all());
  }

  /** What is in the library now, as stored items (to move it into memory). */
  #current(): Stored[] {
    const names = new Map(this.list.map((l) => [l.id, l.name]));
    return [...this.map].map(([id, l]) => ({ id, name: names.get(id) ?? 'LUT', size: l.size, data: l.data }));
  }
}

export const lutLibrary = new LutLibrary();
