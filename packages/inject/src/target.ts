// What the "Edit video" button opens for the asset in Immich's viewer.
import type { AssetSummary } from '@immich-frontend-plugins/kit/immich';
import { parseRenderLink } from '@immich-video/timeline';

export const EDITOR_BASE = '/immich-video/';
/** localStorage prefix for selection handoffs ("Make a video" from selected assets). */
export const HANDOFF_PREFIX = 'immich-video.handoff.';

export interface EditTarget {
  /** The project's anchor: the asset itself, or the one a render was made from. */
  anchorId: string;
}

/**
 * - a video opens itself (its project, or a new one);
 * - a video this editor rendered opens the project it came from (its render link);
 * - photos and everything else: no button (photos join a project via "Make a video" or Add).
 */
export function editTarget(asset: AssetSummary | null, renderLink: unknown): EditTarget | null {
  if (!asset || asset.isTrashed || asset.type !== 'VIDEO') return null;
  const link = parseRenderLink(renderLink);
  return { anchorId: link?.anchorAssetId ?? asset.id.toLowerCase() };
}
