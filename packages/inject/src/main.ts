// Adds to Immich's pages, through the immich-plugins runtime (registerPlugin):
// - an "Edit video" button in the asset viewer, for videos (and videos rendered by immich-video,
//   which open their project);
// - a "Make a video" button in the toolbar shown while assets are selected: a new project from
//   the selected videos and photos.
// Loaded into Immich's page by immich-plugin-loader (/immich-video/inject.js). Without the loader
// (this container's own pass-through) registerPlugin starts the runtime bundled with the kit.
import { withHandoff } from '@immich-frontend-plugins/kit/handoff';
import { getAsset, getAssetMetadataValue, memoize } from '@immich-frontend-plugins/kit/immich';
import { openPluginPage } from '@immich-frontend-plugins/kit/pwa';
import { registerPlugin } from '@immich-frontend-plugins/kit/register';
import { isSafeReturnPath, withParams } from '@immich-frontend-plugins/kit/routes';
import { RENDER_KEY } from '@immich-video/timeline';
// Material Design Icons (Apache-2.0), the icon set Immich uses.
import { mdiMovieEditOutline, mdiMovieOpenPlusOutline } from '@mdi/js';
import { EDITOR_BASE, HANDOFF_PREFIX, editTarget } from './target.ts';

// Shared by `visible` and `href` (the runtime caches each per asset; this makes them one lookup).
const target = memoize(async (id: string) => {
  const asset = await getAsset(id);
  return editTarget(asset, asset?.type === 'VIDEO' ? await getAssetMetadataValue(id, RENDER_KEY) : null);
});

registerPlugin({
  name: 'immich-video',
  apiVersion: 1,
  viewerButtons: [
    {
      id: 'edit',
      label: 'Edit video',
      icon: mdiMovieEditOutline,
      order: 20,
      visible: async (route) => !!(await target(route.assetId)),
      href: async (route) => {
        const t = await target(route.assetId);
        const returnPath = location.pathname + location.search;
        return withParams(EDITOR_BASE, { asset: t?.anchorId ?? route.assetId, return: isSafeReturnPath(returnPath) ? returnPath : null });
      },
    },
  ],
  selectionButtons: [
    {
      id: 'make',
      label: 'Make a video',
      title: 'Make a video with immich-video from the selected videos and photos',
      icon: mdiMovieOpenPlusOutline,
      order: 20,
      onClick: (sel, ctx) => openPluginPage(withHandoff(EDITOR_BASE, 'new', HANDOFF_PREFIX, sel), { newTab: ctx.newTab }),
    },
  ],
});
