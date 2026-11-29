// The few Immich API calls an injected script needs, with plain fetch on Immich's session cookie
// (the script runs inside Immich's page; pulling in @immich/sdk would bloat every page load).

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface AssetSummary {
  id: string;
  type: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'OTHER';
  originalFileName: string;
  isTrashed: boolean;
}

export async function getJson<T>(fetchImpl: FetchLike, url: string): Promise<T | null> {
  try {
    const res = await fetchImpl(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** The asset, or null when it can't be read (not logged in, deleted, network). */
export function getAsset(id: string, fetchImpl: FetchLike = fetch): Promise<AssetSummary | null> {
  return getJson<AssetSummary>(fetchImpl, `/api/assets/${encodeURIComponent(id)}`);
}

/** One metadata value of an asset, or null when it has none under `key`. */
export async function getAssetMetadataValue<T = Record<string, unknown>>(id: string, key: string, fetchImpl: FetchLike = fetch): Promise<T | null> {
  const item = await getJson<{ key: string; value: T }>(fetchImpl, `/api/assets/${encodeURIComponent(id)}/metadata/${encodeURIComponent(key)}`);
  return item?.value ?? null;
}

/** Remembers answers per id for as long as the page is open (the viewer asks again on every re-render). */
export function memoize<T>(fn: (id: string) => Promise<T>): (id: string) => Promise<T> {
  const known = new Map<string, Promise<T>>();
  return (id) => {
    let hit = known.get(id);
    if (!hit) {
      hit = fn(id);
      known.set(id, hit);
    }
    return hit;
  };
}
