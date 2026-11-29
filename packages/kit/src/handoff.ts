// How a button in Immich's selection toolbar hands the selected assets to a plugin page: the ids
// go into localStorage (Immich and the plugin share the origin) under a one-off key, and the page
// gets only the key in its URL (thousands of ids don't fit in a URL).
//
// Every plugin uses its own prefix, e.g. "immich-video.handoff.".
import { UUID } from './routes.ts';

/** Handoffs older than this are removed (a page reads its own right away). */
export const HANDOFF_MAX_AGE_MS = 24 * 3600 * 1000;

export interface SelectionHandoff {
  ids: string[];
  /** Where the selection was made: album:<id>, person:<id> or timeline. */
  context: string;
  /** How many assets Immich said were selected (ids can be fewer when some couldn't be read). */
  expected: number;
  /** Immich page to go back to. */
  returnPath: string;
  createdAt: number;
}

export function newHandoffKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Checks a stored handoff; null when it isn't one. Ids are lower-cased and de-duplicated, order kept. */
export function parseHandoff(value: unknown): SelectionHandoff | null {
  if (!value || typeof value !== 'object') return null;
  const o = value as Record<string, unknown>;
  if (!Array.isArray(o.ids)) return null;
  const ids = [...new Set(o.ids.filter((id): id is string => typeof id === 'string' && UUID.test(id)).map((id) => id.toLowerCase()))];
  const returnPath = typeof o.returnPath === 'string' && o.returnPath.startsWith('/') && !o.returnPath.startsWith('//') ? o.returnPath : '/';
  return {
    ids,
    context: typeof o.context === 'string' ? o.context : 'timeline',
    expected: typeof o.expected === 'number' && Number.isFinite(o.expected) ? Math.max(0, Math.round(o.expected)) : ids.length,
    returnPath,
    createdAt: typeof o.createdAt === 'number' ? o.createdAt : 0,
  };
}

/** Keys (with `prefix`) of handoffs to remove: older than the max age, or unreadable. */
export function staleHandoffKeys(prefix: string, entries: [key: string, value: string | null][], now: number): string[] {
  return entries
    .filter(([key]) => key.startsWith(prefix))
    .filter(([, value]) => {
      try {
        const h = parseHandoff(JSON.parse(value ?? ''));
        return !h || now - h.createdAt > HANDOFF_MAX_AGE_MS;
      } catch {
        return true;
      }
    })
    .map(([key]) => key);
}

/** Minimal Storage surface, so tests can pass a Map-backed fake. */
export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Stores a handoff under a new key (clearing stale ones first) and returns the key. */
export function writeHandoff(storage: StorageLike, prefix: string, handoff: SelectionHandoff): string {
  const entries: [string, string | null][] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k) entries.push([k, storage.getItem(k)]);
  }
  for (const k of staleHandoffKeys(prefix, entries, Date.now())) storage.removeItem(k);
  const key = newHandoffKey();
  storage.setItem(prefix + key, JSON.stringify(handoff));
  return key;
}

/** Reads (and removes) the handoff stored under `key`; null when it's missing or unreadable. */
export function takeHandoff(storage: StorageLike, prefix: string, key: string): SelectionHandoff | null {
  const raw = storage.getItem(prefix + key);
  storage.removeItem(prefix + key);
  try {
    return parseHandoff(JSON.parse(raw ?? ''));
  } catch {
    return null;
  }
}
