// Clips and photo overlays whose Immich asset is gone (deleted, or in the trash): the editor finds
// them when it opens a project and offers to take them out (the export can't read them).
// projectAssetIds (stored.ts) lists the assets to check.
import type { Clip, Project } from './types.ts';

/** The clips whose asset is in `missing`. */
export const missingClips = (project: Project, missing: ReadonlySet<string>): Clip[] => project.clips.filter((c) => missing.has(c.assetId));

/** How many photo overlays use an asset in `missing`. */
export const missingOverlayCount = (project: Project, missing: ReadonlySet<string>): number =>
  project.overlays.filter((o) => o.kind === 'image' && missing.has(o.assetId)).length;

/**
 * The project without the clips and photo overlays whose asset is in `missing`. A project needs a
 * clip: when every clip is missing, the clips stay (only the overlays go).
 */
export function removeMissing(project: Project, missing: ReadonlySet<string>): Project {
  const clips = project.clips.filter((c) => !missing.has(c.assetId));
  const overlays = project.overlays.filter((o) => o.kind !== 'image' || !missing.has(o.assetId));
  const keepClips = clips.length === 0 || clips.length === project.clips.length;
  if (keepClips && overlays.length === project.overlays.length) return project;
  return { ...project, clips: keepClips ? project.clips : clips, overlays };
}
