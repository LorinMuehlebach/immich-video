<script lang="ts">
  // Bottom sheet: videos and photos taken around the anchor's date. Tap to pick (in order), then Add.
  // `photos`: photos only, for image overlays (a logo or sticker), from any date by default.
  import { formatTime } from '@immich-video/timeline';
  import { mdiClose, mdiPlay } from '@mdi/js';
  import { nearbyAssets, thumbnailUrl, type AssetInfo } from '../api.ts';
  import Icon from './Icon.svelte';

  let {
    around,
    onadd,
    onclose,
    photos = false,
  }: { around: string; onadd: (assets: AssetInfo[]) => void; onclose: () => void; photos?: boolean } = $props();

  // svelte-ignore state_referenced_locally
  let days = $state(photos ? 0 : 3);
  let assets = $state<AssetInfo[] | null>(null);
  let error = $state('');
  let picked = $state<string[]>([]);

  $effect(() => {
    const span = days;
    assets = null;
    error = '';
    nearbyAssets(around, span, 200, photos).then(
      (a) => (assets = a),
      (e) => (error = e instanceof Error ? e.message : String(e)),
    );
  });

  function toggle(id: string) {
    picked = picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id];
  }

  function add() {
    const byId = new Map((assets ?? []).map((a) => [a.assetId, a]));
    onadd(picked.map((id) => byId.get(id)).filter((a): a is AssetInfo => !!a));
  }
</script>

<div class="backdrop" role="presentation" onclick={onclose}></div>
<div class="sheet" role="dialog" aria-label={photos ? 'Add a photo over the video' : 'Add videos and photos'}>
  <header>
    <button class="icon" onclick={onclose} aria-label="Close"><Icon path={mdiClose} /></button>
    <strong>{photos ? 'Add photos' : 'Add clips'}</strong>
    <select bind:value={days} aria-label="Taken within">
      <option value={1}>± 1 day</option>
      <option value={3}>± 3 days</option>
      <option value={14}>± 2 weeks</option>
      <option value={90}>± 3 months</option>
      <option value={0}>Any date</option>
    </select>
    <button class="primary" disabled={!picked.length} onclick={add}>Add {picked.length || ''}</button>
  </header>
  {#if error}
    <p class="msg error">{error}</p>
  {:else if !assets}
    <p class="msg">Loading…</p>
  {:else if !assets.length}
    <p class="msg">{days ? 'Nothing taken around this date.' : 'Nothing found.'}</p>
  {:else}
    <div class="grid">
      {#each assets as a (a.assetId)}
        {@const n = picked.indexOf(a.assetId)}
        <button class="cell" class:picked={n >= 0} onclick={() => toggle(a.assetId)} aria-pressed={n >= 0} aria-label={a.fileName}>
          <img src={thumbnailUrl(a.assetId)} alt="" loading="lazy" />
          {#if a.kind === 'video'}
            <span class="dur"><Icon path={mdiPlay} size={14} />{formatTime(a.duration ?? 0, 0)}</span>
          {/if}
          {#if n >= 0}<span class="order">{n + 1}</span>{/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: 10;
  }
  .sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    max-height: 80dvh;
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border-radius: 16px 16px 0 0;
    z-index: 11;
    padding-bottom: env(safe-area-inset-bottom);
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border-bottom: 1px solid var(--line);
  }
  header strong {
    flex: 1;
  }
  select {
    min-height: var(--hit);
    background: var(--panel-2);
    color: var(--text);
    border: 0;
    border-radius: 10px;
    padding: 0 8px;
    font: inherit;
  }
  .msg {
    padding: 24px;
    text-align: center;
    color: var(--muted);
  }
  .error {
    color: var(--danger);
  }
  .grid {
    overflow-y: auto;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 2px;
    padding: 2px;
  }
  .cell {
    position: relative;
    padding: 0;
    border-radius: 0;
    aspect-ratio: 1;
    overflow: hidden;
    background: #222;
  }
  .cell img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .cell.picked img {
    opacity: 0.6;
  }
  .cell.picked {
    box-shadow: inset 0 0 0 3px var(--accent);
  }
  .dur {
    position: absolute;
    right: 4px;
    bottom: 4px;
    display: inline-flex;
    align-items: center;
    font-size: 11px;
    background: rgba(0, 0, 0, 0.6);
    border-radius: 4px;
    padding: 0 4px 0 2px;
  }
  .order {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 24px;
    height: 24px;
    border-radius: 12px;
    background: var(--accent);
    font-size: 13px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
</style>
