// What the editor opens: ?asset=<id> (that asset's project, or a new one on it) or ?new=<key>
// (a project from a selection made in Immich; the earliest asset becomes the anchor).
import { takeHandoff } from '@immich-frontend-plugins/kit/handoff';
import { isSafeReturnPath } from '@immich-frontend-plugins/kit/routes';
import { HANDOFF_PREFIX } from '@immich-video/inject/target';
import { createProject, insertClip, newClip, projectAssetIds, type Project, type StoredRead } from '@immich-video/timeline';
import { goneAssets, loadAsset, loadStored, type AssetInfo } from './api.ts';
import { newId } from './id.ts';

export interface Opened {
  project: Project;
  /** The project as it is stored in Immich (false: new, or changed by adding a selection). */
  saved: boolean;
  anchor: AssetInfo;
  returnPath: string;
  /** Assets the project uses that are gone from Immich (deleted, or in the trash). */
  missing: Set<string>;
  /**
   * What was stored when it opened, for the save's check (saveConflict): whether there was a
   * project and its revision. `replacesDamaged`: the user chose to start over on a damaged one.
   */
  base: { exists: boolean; revision: string | null; replacesDamaged: boolean };
}

/** The project's assets that are gone, besides those just loaded (`present`). */
const missingOf = (project: Project, present: readonly string[]): Promise<Set<string>> =>
  goneAssets(projectAssetIds(project).filter((id) => !present.includes(id)));

export class OpenError extends Error {
  constructor(
    message: string,
    /** A way out offered next to the message. */
    readonly action?: { label: string; href: string },
  ) {
    super(message);
  }
}

/**
 * The stored project, or null when there is none. One this version can't read stops the editor
 * (it would otherwise start a new project and replace it on save); a damaged one can be started
 * over with `?replace=damaged`, which `replace` carries.
 */
function usable(stored: StoredRead, replace: boolean): Project | null {
  if (stored.kind === 'project') return stored.project;
  if (stored.kind === 'none') return null;
  if (stored.reason === 'newer') {
    throw new OpenError(
      'This video’s project was saved by a newer version of the video editor. Reload the page to get the newer editor; if that doesn’t help, update immich-video on the server. This version leaves the project alone.',
    );
  }
  if (replace) return null;
  const url = new URL(location.href);
  url.searchParams.set('replace', 'damaged');
  throw new OpenError('This video’s project can’t be read: it seems damaged. The editor leaves it alone unless you start over, which replaces it when you save.', {
    label: 'Start over',
    href: url.pathname + url.search,
  });
}

/** Loads a few at a time (phones on slow connections, servers with rate limits). */
async function loadAll(ids: string[], concurrency = 6): Promise<AssetInfo[]> {
  const out: (AssetInfo | null)[] = new Array(ids.length).fill(null);
  let next = 0;
  async function worker() {
    while (next < ids.length) {
      const i = next++;
      out[i] = await loadAsset(ids[i]!).catch(() => null);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));
  return out.filter((a): a is AssetInfo => a !== null);
}

export async function open(params: URLSearchParams): Promise<Opened> {
  const ret = params.get('return');
  const newKey = params.get('new');
  if (newKey) {
    const handoff = takeHandoff(localStorage, HANDOFF_PREFIX, newKey);
    if (!handoff) throw new OpenError('The selection from Immich has expired. Select the videos and photos again.');
    const assets = (await loadAll(handoff.ids)).sort((a, b) => a.takenAt.localeCompare(b.takenAt));
    const anchor = assets[0];
    if (!anchor) throw new OpenError('None of the selected assets is a video or photo this editor can use.');
    // A project already on the anchor is continued: the selection is added to its end.
    const stored = await loadStored(anchor.assetId);
    let project = usable(stored, false) ?? createProject(anchor, newId);
    const already = new Set(project.clips.map((c) => c.assetId));
    for (const a of assets) if (!already.has(a.assetId)) project = insertClip(project, newClip(newId(), a));
    const missing = await missingOf(project, assets.map((a) => a.assetId));
    return {
      project,
      saved: false,
      anchor,
      returnPath: isSafeReturnPath(handoff.returnPath) ? handoff.returnPath : '/',
      missing,
      base: { exists: stored.kind === 'project', revision: stored.kind === 'project' ? stored.revision : null, replacesDamaged: false },
    };
  }

  const id = params.get('asset');
  if (!id) throw new OpenError('Open the editor from a video in Immich (the “Edit video” button).');
  const anchor = await loadAsset(id).catch(() => null);
  if (!anchor) throw new OpenError('This asset can’t be opened: it is not a video or photo, or it was deleted.');
  const read = await loadStored(anchor.assetId);
  const replacesDamaged = params.get('replace') === 'damaged' && read.kind === 'unreadable' && read.reason === 'damaged';
  const stored = usable(read, replacesDamaged);
  return {
    missing: stored ? await missingOf(stored, [anchor.assetId]) : new Set(),
    project: stored ?? createProject(anchor, newId),
    saved: stored !== null,
    base: { exists: read.kind === 'project', revision: read.kind === 'project' ? read.revision : null, replacesDamaged },
    anchor,
    returnPath: ret && isSafeReturnPath(ret) ? ret : `/photos/${anchor.assetId}`,
  };
}
