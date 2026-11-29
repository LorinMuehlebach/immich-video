// Which Immich pages show a single asset, and what context they were opened from.
// Same rules as immich-raw's packages/inject/src/routes.ts (Immich 3.3.6 / 3.4.0).

export const UUID_SOURCE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const UUID = new RegExp(`^${UUID_SOURCE}$`, 'i');

const VIEWER = new RegExp(`/photos/(${UUID_SOURCE})(?:/|$)`, 'i');
const ALBUM = new RegExp(`^/albums/(${UUID_SOURCE})/`, 'i');
const PERSON = new RegExp(`^/people/(${UUID_SOURCE})/`, 'i');
const ALBUM_PAGE = new RegExp(`^/albums/(${UUID_SOURCE})(?:/|$)`, 'i');
const PERSON_PAGE = new RegExp(`^/people/(${UUID_SOURCE})(?:/|$)`, 'i');
// Shared links, trash and the locked folder: no editing there.
const EXCLUDED = /^\/(share|s|trash|locked)(\/|$)/i;

export interface ViewerRoute {
  assetId: string;
  /** Where the viewer was opened from: album:<id>, person:<id> or timeline. */
  context: string;
}

export function isExcludedPath(pathname: string): boolean {
  return EXCLUDED.test(pathname);
}

/** The page a selection was made on: album:<id>, person:<id> or timeline (everything else). */
export function pageContext(pathname: string): string {
  const album = ALBUM_PAGE.exec(pathname);
  if (album) return `album:${album[1]!.toLowerCase()}`;
  const person = PERSON_PAGE.exec(pathname);
  if (person) return `person:${person[1]!.toLowerCase()}`;
  return 'timeline';
}

export function parseViewerRoute(pathname: string): ViewerRoute | null {
  if (EXCLUDED.test(pathname)) return null;
  const match = VIEWER.exec(pathname);
  if (!match) return null;
  const assetId = match[1]!.toLowerCase();
  const album = ALBUM.exec(pathname);
  if (album) return { assetId, context: `album:${album[1]!.toLowerCase()}` };
  const person = PERSON.exec(pathname);
  if (person) return { assetId, context: `person:${person[1]!.toLowerCase()}` };
  return { assetId, context: 'timeline' };
}

/** Accepts only same-origin paths ("/x"), never "//host", "/\host" or "https://…". */
export function isSafeReturnPath(value: string): boolean {
  return value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\');
}

/** `base` with query parameters added (base may already have some). Empty values are left out. */
export function withParams(base: string, params: Record<string, string | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) search.set(k, v);
  const query = search.toString();
  if (!query) return base;
  return `${base}${base.includes('?') ? '&' : '?'}${query}`;
}

/** What `isInstalledApp` reads: the page's `matchMedia` and Safari's `navigator.standalone`. */
export interface AppWindowLike {
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: object;
}

/**
 * Immich runs as an installed app (home screen / installed from the browser). A new tab there
 * leaves the app (on iOS for Safari, whose storage the app doesn't share), so plugin pages open
 * in the app's own window instead.
 */
export function isInstalledApp(win: AppWindowLike): boolean {
  if ((win.navigator as { standalone?: unknown } | undefined)?.standalone === true) return true;
  if (typeof win.matchMedia !== 'function') return false;
  return ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some((mode) => win.matchMedia!(`(display-mode: ${mode})`).matches);
}
