// Adds to Immich's pages:
// - an "Edit video" button in the asset viewer, for videos (and videos rendered by immich-video,
//   which open their project);
// - a "Make a video" button in the toolbar shown while assets are selected: a new project from
//   the selected videos and photos.
// Loaded into Immich's page by the proxy (/immich-video/inject.js) or by a plugin host.
import { ACTIONS_SELECTOR, iconButton, linkTo, removeMarked, watchPage } from '@immich-plugins/kit/dom';
import { writeHandoff, type SelectionHandoff } from '@immich-plugins/kit/handoff';
import { getAsset, getAssetMetadataValue, memoize } from '@immich-plugins/kit/immich';
import { isExcludedPath, isInstalledApp, isSafeReturnPath, pageContext, parseViewerRoute, withParams } from '@immich-plugins/kit/routes';
import { installDownloadCatcher, selectedIds, selectionBar } from '@immich-plugins/kit/selection';
import { RENDER_KEY } from '@immich-video/timeline';
// Material Design Icons (Apache-2.0), the icon set Immich uses.
import { mdiMovieEditOutline, mdiMovieOpenPlusOutline } from '@mdi/js';
import { EDITOR_BASE, HANDOFF_PREFIX, editTarget } from './target.ts';

declare global {
  interface Window {
    __immichVideoButton?: boolean;
  }
}

const EDIT_ATTR = 'data-immich-video-edit';
const MAKE_ATTR = 'data-immich-video-make';


function install(): void {
  if (window.__immichVideoButton) return;
  window.__immichVideoButton = true;
  installDownloadCatcher();

  const resolve = memoize(async (id: string) => {
    const asset = await getAsset(id);
    if (asset?.type !== 'VIDEO') return editTarget(asset, null);
    return editTarget(asset, await getAssetMetadataValue(id, RENDER_KEY));
  });
  let generation = 0;

  function updateSelection(): void {
    const bar = isExcludedPath(location.pathname) ? null : selectionBar();
    const group = bar ? (bar.querySelector('.ms-auto') ?? bar) : null;
    removeMarked(MAKE_ATTR, (b) => !!group && b.parentElement === group);
    if (!group || group.querySelector(`[${MAKE_ATTR}]`)) return;
    const button = iconButton(group.querySelector('button'), 'Make a video', mdiMovieOpenPlusOutline);
    button.setAttribute(MAKE_ATTR, '');
    button.title = 'Make a video with immich-video from the selected videos and photos';
    let busy = false;
    button.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (busy) return;
      busy = true;
      void makeVideo(button.closest('nav') ?? group, e.shiftKey).finally(() => (busy = false));
    });
    group.prepend(button);
  }

  async function update(): Promise<void> {
    updateSelection();
    const gen = ++generation;
    const route = parseViewerRoute(location.pathname);
    if (!route || !document.querySelector(ACTIONS_SELECTOR)) {
      removeMarked(EDIT_ATTR);
      return;
    }
    const target = await resolve(route.assetId);
    if (gen !== generation) return; // a newer navigation superseded this one
    const bar = document.querySelector(ACTIONS_SELECTOR);
    removeMarked(EDIT_ATTR, (b) => !!target && b.parentElement === bar && b.dataset.sourceAsset === route.assetId);
    if (!bar || !target || bar.querySelector(`[${EDIT_ATTR}]`)) return;
    const button = iconButton(bar.querySelector('button'), 'Edit video', mdiMovieEditOutline);
    button.setAttribute(EDIT_ATTR, '');
    button.dataset.sourceAsset = route.assetId;
    const returnPath = location.pathname + location.search;
    linkTo(button, withParams(EDITOR_BASE, { asset: target.anchorId, return: isSafeReturnPath(returnPath) ? returnPath : null }));
    bar.prepend(button);
  }

  watchPage(() => void update());
}

/** Hands the selection to the editor's "new project" page, in a new tab (this one with Shift or in the installed app). */
async function makeVideo(bar: Element, sameTab: boolean): Promise<void> {
  const { ids, expected } = await selectedIds(bar);
  if (!ids.length) return;
  const handoff: SelectionHandoff = {
    ids,
    context: pageContext(location.pathname),
    expected,
    returnPath: location.pathname + location.search,
    createdAt: Date.now(),
  };
  let key: string;
  try {
    key = writeHandoff(localStorage, HANDOFF_PREFIX, handoff);
  } catch (e) {
    console.warn('immich-video: could not hand the selection to the editor', e);
    return;
  }
  const url = withParams(EDITOR_BASE, { new: key });
  if (sameTab || isInstalledApp(window)) location.assign(url);
  else window.open(url, '_blank');
}

install();
