// The local draft: the project as it is on screen, kept in this browser's storage while it has
// unsaved changes, so closing the tab (or a phone dropping it in the background) loses nothing.
// One per anchor; removed once saved. Only the project: the undo history stays in the session.
import { parseProject, toStored, type Project } from '@immich-video/timeline';

const PREFIX = 'immich-video.draft.';
/** Drafts older than this are dropped when the editor starts. */
const MAX_AGE_MS = 30 * 24 * 3600 * 1000;

export interface Draft {
  project: Project;
  /** When it was written (ms since 1970). */
  at: number;
  /** The stored revision the editor had read when the draft was made (see saveConflict). */
  base: string | null;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

const keyOf = (anchorId: string) => PREFIX + anchorId;

/** Writes the draft; false when the storage refuses (full, or private browsing). */
export function writeDraft(store: Store, project: Project, base: string | null, at = Date.now()): boolean {
  try {
    store.setItem(keyOf(project.anchorAssetId), JSON.stringify({ at, base, project: toStored(project) }));
    return true;
  } catch {
    return false;
  }
}

/** The draft for `anchorId`, or null (none, or one this version can't read). */
export function readDraft(store: Store, anchorId: string): Draft | null {
  try {
    const raw = store.getItem(keyOf(anchorId));
    if (!raw) return null;
    const v = JSON.parse(raw) as { at?: unknown; base?: unknown; project?: unknown };
    const project = parseProject(v.project);
    if (!project || project.anchorAssetId !== anchorId || typeof v.at !== 'number') return null;
    return { project, at: v.at, base: typeof v.base === 'string' ? v.base : null };
  } catch {
    return null;
  }
}

export function clearDraft(store: Store, anchorId: string): void {
  try {
    store.removeItem(keyOf(anchorId));
  } catch {
    // Nothing to do.
  }
}

/** Removes drafts older than MAX_AGE_MS (and broken ones). */
export function pruneDrafts(store: Store, now = Date.now()): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
    for (const k of keys) {
      const d = readDraft(store, k.slice(PREFIX.length));
      if (!d || now - d.at > MAX_AGE_MS) store.removeItem(k);
    }
  } catch {
    // Nothing to do.
  }
}

/** Whether the draft holds something other than `project` (else there is nothing to restore). */
export const draftDiffers = (draft: Draft, project: Project): boolean =>
  JSON.stringify(toStored(draft.project)) !== JSON.stringify(toStored(project));
