// The manifest every Immich frontend plugin serves at /<name>/plugin.json. A plugin host (the
// future immich-plugins front container) reads it to proxy the plugin and load its buttons.
// See docs/plugin-contract.md.

export const MANIFEST_VERSION = 1;

export interface PluginManifest {
  manifestVersion: 1;
  /** URL-safe name; the plugin is served under /<name>/. */
  name: string;
  /** Human-readable name. */
  title: string;
  version: string;
  /** Script added to Immich's pages, relative to /<name>/ (omit for a plugin without buttons). */
  inject?: string;
  /** Immich versions the plugin was tested with, as major.minor ranges like "3.4". */
  immich: string[];
}

const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const MAJOR_MINOR = /^\d+\.\d+$/;

/** Checks a manifest; null when it isn't a valid one. */
export function parseManifest(value: unknown): PluginManifest | null {
  if (!value || typeof value !== 'object') return null;
  const o = value as Record<string, unknown>;
  if (o.manifestVersion !== MANIFEST_VERSION) return null;
  if (typeof o.name !== 'string' || !NAME.test(o.name)) return null;
  if (typeof o.title !== 'string' || !o.title.trim()) return null;
  if (typeof o.version !== 'string' || !o.version.trim()) return null;
  if (o.inject !== undefined && (typeof o.inject !== 'string' || !isRelativePath(o.inject))) return null;
  if (!Array.isArray(o.immich) || !o.immich.every((v) => typeof v === 'string' && MAJOR_MINOR.test(v))) return null;
  return {
    manifestVersion: MANIFEST_VERSION,
    name: o.name,
    title: o.title.trim(),
    version: o.version.trim(),
    ...(o.inject !== undefined ? { inject: o.inject } : {}),
    immich: [...(o.immich as string[])],
  };
}

/** A path inside the plugin's own folder: no scheme, no leading slash, no "..". */
function isRelativePath(p: string): boolean {
  return !!p && !p.startsWith('/') && !p.includes('\\') && !/^[a-z][a-z0-9+.-]*:/i.test(p) && !p.split('/').includes('..');
}

/** Where a plugin's injected script is served. */
export function injectUrl(manifest: PluginManifest): string | null {
  return manifest.inject ? `/${manifest.name}/${manifest.inject}` : null;
}
