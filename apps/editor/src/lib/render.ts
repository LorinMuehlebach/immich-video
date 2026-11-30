// Where an export goes: into Immich next to the project's anchor (same date, place and albums,
// stacked with it, the previous export of the project moved to the trash), or a download.
import {
  addAssetsToAlbum,
  createStack,
  deleteAssets,
  getAllAlbums,
  getAssetInfo,
  getAssetMetadata,
  getStack,
  updateAsset,
  updateAssetMetadata,
  type AssetResponseDto,
  type UpdateAssetDto,
} from '@immich/sdk';
import { RENDER_KEY, type Project } from '@immich-video/timeline';

/** On the anchor: the project's latest export, so the next one can replace it. */
export const LAST_RENDER_KEY = 'immich-video.last-render';

export type SaveStep = 'upload' | 'details' | 'stack' | 'cleanup';

export function renderFilename(anchorName: string): string {
  const dot = anchorName.lastIndexOf('.');
  return `${dot > 0 ? anchorName.slice(0, dot) : anchorName}.edit.mp4`;
}

/** Minutes `timeZone` is ahead of UTC at `date`; null for an unknown zone. */
function zoneOffsetMinutes(date: Date, timeZone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(date);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    return Math.round((local - Math.floor(date.getTime() / 1000) * 1000) / 60_000);
  } catch {
    return null;
  }
}

/**
 * '2026-01-01T08:00:00.000Z' + 'Europe/Zurich' -> '2026-01-01T09:00:00.000+01:00'. Immich keeps a
 * video's local time only when the date carries its offset.
 */
export function withZoneOffset(iso: string, timeZone: string | null | undefined): string {
  if (!timeZone) return iso;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const off = zoneOffsetMinutes(d, timeZone);
  if (off === null) return iso;
  const local = new Date(d.getTime() + off * 60_000).toISOString().slice(0, 23);
  const a = Math.abs(off);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${local}${off < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

/** The anchor's date, place and description, for the export. */
export function detailsFrom(anchor: AssetResponseDto): UpdateAssetDto {
  const exif = anchor.exifInfo;
  const dto: UpdateAssetDto = {};
  if (exif?.dateTimeOriginal) dto.dateTimeOriginal = withZoneOffset(exif.dateTimeOriginal, exif.timeZone);
  if (typeof exif?.latitude === 'number' && typeof exif?.longitude === 'number') {
    dto.latitude = exif.latitude;
    dto.longitude = exif.longitude;
  }
  if (exif?.description?.trim()) dto.description = exif.description;
  return dto;
}

function upload(file: Blob, filename: string, createdAt: string, metadata: { key: string; value: Record<string, unknown> }[], onProgress: (f: number) => void): Promise<{ id: string; duplicate: boolean }> {
  const form = new FormData();
  form.append('assetData', file, filename);
  form.append('fileCreatedAt', createdAt);
  form.append('fileModifiedAt', new Date().toISOString());
  form.append('filename', filename);
  form.append('metadata', JSON.stringify(metadata));
  // XMLHttpRequest rather than fetch: it reports upload progress.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/assets');
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => reject(new Error('Upload failed: network error.'));
    xhr.onload = () => {
      type Body = { id?: string; status?: string; message?: string };
      let body: Body | null = null;
      try {
        body = JSON.parse(xhr.responseText) as Body;
      } catch {
        body = null;
      }
      if ((xhr.status === 200 || xhr.status === 201) && body?.id) resolve({ id: body.id, duplicate: body.status === 'duplicate' });
      else reject(new Error(`Upload failed (HTTP ${xhr.status})${body?.message ? `: ${body.message}` : ''}`));
    };
    xhr.send(form);
  });
}

async function readMetadata(assetId: string, key: string): Promise<Record<string, unknown> | null> {
  try {
    const items = await getAssetMetadata({ id: assetId });
    return (items.find((i) => i.key === key)?.value as Record<string, unknown> | undefined) ?? null;
  } catch {
    return null;
  }
}

/**
 * Uploads `file` as the project's export and returns its asset id. Steps that only copy details
 * (albums, stacking, trashing the previous export) report a warning instead of failing the save.
 */
export async function saveRender(
  project: Project,
  file: Blob,
  onStep: (step: SaveStep, fraction: number) => void,
  onWarning: (message: string) => void,
): Promise<string> {
  const anchorId = project.anchorAssetId;
  const anchor = await getAssetInfo({ id: anchorId });
  const previous = (await readMetadata(anchorId, LAST_RENDER_KEY))?.assetId;
  const renderedAt = new Date().toISOString();

  onStep('upload', 0);
  const { id } = await upload(
    file,
    renderFilename(anchor.originalFileName),
    anchor.fileCreatedAt,
    [{ key: RENDER_KEY, value: { anchorAssetId: anchorId, renderedAt, app: 'immich-video' } }],
    (f) => onStep('upload', f),
  );

  onStep('details', 0);
  const details = detailsFrom(anchor);
  try {
    if (Object.keys(details).length) await updateAsset({ id, updateAssetDto: details });
  } catch {
    onWarning('The date and place of the original couldn’t be copied.');
  }
  const albums = await getAllAlbums({ assetId: anchorId }).catch(() => []);
  // Shared albums may not allow adding.
  await Promise.allSettled(albums.map((a) => addAssetsToAlbum({ id: a.id, bulkIdsDto: { ids: [id] } })));
  await updateAssetMetadata({ id: anchorId, assetMetadataUpsertDto: { items: [{ key: LAST_RENDER_KEY, value: { assetId: id, renderedAt } }] } });

  // The export goes in front of the anchor's stack (with whatever else is stacked there).
  onStep('stack', 0);
  try {
    const others = anchor.stack ? (await getStack({ id: anchor.stack.id })).assets.map((a) => a.id) : [anchorId];
    const ids = [id, ...others.filter((a) => a !== id && a !== previous)];
    if (!ids.includes(anchorId)) ids.push(anchorId);
    await createStack({ stackCreateDto: { assetIds: ids } });
  } catch {
    onWarning('The export couldn’t be stacked with the original.');
  }

  // The project's previous export goes to the trash (restorable there).
  onStep('cleanup', 0);
  if (typeof previous === 'string' && previous !== id) {
    try {
      await deleteAssets({ assetBulkDeleteDto: { ids: [previous] } });
    } catch {
      // Already deleted, or not ours any more: nothing to clean up.
    }
  }
  onStep('cleanup', 1);
  return id;
}

/** Saves `file` to the device through the browser's download. */
export function download(file: Blob, filename: string): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
