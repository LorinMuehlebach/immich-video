// Immich API for the editor: Immich's session cookie (the editor is served on Immich's own address),
// or in development the API key the dev server adds (vite.config.ts).
import {
  getAssetInfo,
  defaults,
  isHttpError,
  getAssetMetadata,
  searchAssets,
  AssetTypeEnum,
  updateAssetMetadata,
  type AssetResponseDto,
} from '@immich/sdk';
import { PROJECT_KEY, readStored, toStored, type ClipAsset, type Project, type StoredRead } from '@immich-video/timeline';

export function initApi(): void {
  // No API key: requests carry Immich's session cookie (same origin). The SDK's init() would set
  // an x-api-key header even when empty.
  defaults.baseUrl = '/api';
}

export const playbackUrl = (id: string): string => `/api/assets/${encodeURIComponent(id)}/video/playback`;
export const originalUrl = (id: string): string => `/api/assets/${encodeURIComponent(id)}/original`;
export const thumbnailUrl = (id: string, size: 'thumbnail' | 'preview' | 'fullsize' = 'thumbnail'): string =>
  `/api/assets/${encodeURIComponent(id)}/thumbnail?size=${size}`;

export interface AssetInfo extends ClipAsset {
  fileName: string;
  takenAt: string;
}

/** Immich's asset as something a clip can be made from; null for types the editor can't use. */
export function toAssetInfo(a: AssetResponseDto): AssetInfo | null {
  if (a.isTrashed || (a.type !== 'VIDEO' && a.type !== 'IMAGE')) return null;
  return {
    assetId: a.id.toLowerCase(),
    kind: a.type === 'VIDEO' ? 'video' : 'image',
    // Immich gives milliseconds; the timeline counts microseconds.
    duration: a.duration != null ? Math.round(Number(a.duration) * 1000) : null,
    width: a.width,
    height: a.height,
    fileName: a.originalFileName,
    takenAt: a.localDateTime ?? a.fileCreatedAt,
  };
}

export async function loadAsset(id: string): Promise<AssetInfo | null> {
  return toAssetInfo(await getAssetInfo({ id }));
}

/**
 * Whether asset `id` is gone: deleted (Immich answers 400 "not found or no access", or 403/404)
 * or in the trash. Null when that can't be told (offline, a server error): not counted as gone.
 */
export async function assetGone(id: string): Promise<boolean | null> {
  try {
    return (await getAssetInfo({ id })).isTrashed;
  } catch (e) {
    return isHttpError(e) && [400, 403, 404].includes(e.status) ? true : null;
  }
}

/** Of `ids`, the assets that are gone (see assetGone), a few at a time. */
export async function goneAssets(ids: readonly string[], concurrency = 6): Promise<Set<string>> {
  const gone = new Set<string>();
  let next = 0;
  async function worker() {
    while (next < ids.length) {
      const id = ids[next++]!;
      if ((await assetGone(id)) === true) gone.add(id);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));
  return gone;
}

/** What is stored on `anchorId`: no project, a project (with its revision), or one this version can't read. */
export async function loadStored(anchorId: string): Promise<StoredRead> {
  const items = await getAssetMetadata({ id: anchorId });
  return readStored(items.find((i) => i.key === PROJECT_KEY)?.value);
}

/** Stores `project` on its anchor as `revision` (new on every save: see saveConflict). */
export async function saveProject(project: Project, revision: string): Promise<void> {
  await updateAssetMetadata({
    id: project.anchorAssetId,
    assetMetadataUpsertDto: { items: [{ key: PROJECT_KEY, value: toStored(project, revision) }] },
  });
}

/**
 * Videos and photos taken within `days` of `around` (any date when `days` is 0), newest first:
 * what the Add sheet offers. `photos`: photos only (for image overlays).
 */
export async function nearbyAssets(around: string, days = 3, size = 200, photos = false): Promise<AssetInfo[]> {
  const t = new Date(around).getTime();
  const span = days * 24 * 3600 * 1000;
  const res = await searchAssets({
    metadataSearchDto: {
      ...(days > 0 ? { takenAfter: new Date(t - span).toISOString(), takenBefore: new Date(t + span).toISOString() } : {}),
      ...(photos ? { type: AssetTypeEnum.Image } : {}),
      size,
      withStacked: true,
    },
  });
  return res.assets.items.map(toAssetInfo).filter((a): a is AssetInfo => a !== null);
}
