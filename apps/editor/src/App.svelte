<script lang="ts">
  import {
    clipLength,
    formatTime,
    frameDuration,
    insertClip,
    locate,
    newClip,
    removeClip,
    snapToFrame,
    splitAt,
    trimClip,
    type Edge,
    type Micros,
    type Project,
  } from '@immich-video/timeline';
  import { untrack } from 'svelte';
  import { mdiClose, mdiContentSave, mdiContentSaveCheck, mdiPause, mdiPlay, mdiPlus, mdiRedo, mdiScissorsCutting, mdiUndo } from '@mdi/js';
  import { saveProject, type AssetInfo } from './lib/api.ts';
  import { History } from './lib/history.svelte.ts';
  import { newId } from './lib/id.ts';
  import { OpenError, open, type Opened } from './lib/open.ts';
  import { Player } from './lib/player.svelte.ts';
  import AddSheet from './lib/ui/AddSheet.svelte';
  import Icon from './lib/ui/Icon.svelte';
  import Preview from './lib/ui/Preview.svelte';
  import Timeline from './lib/ui/Timeline.svelte';
  import ToolPanel from './lib/ui/ToolPanel.svelte';

  let opened = $state<Opened | null>(null);
  let loadError = $state('');
  let history = $state<History | null>(null);
  let player = $state<Player | null>(null);
  let selectedId = $state<string | null>(null);
  let adding = $state(false);
  let saving = $state(false);
  let toast = $state('');

  const params = new URLSearchParams(location.search);
  open(params).then(
    (o) => {
      opened = o;
      const h = new History(o.project, o.saved);
      history = h;
      player = new Player(() => h.current);
      selectedId = o.project.clips[0]?.id ?? null;
      // A project from a selection lives on its anchor from now on (reload opens the same).
      if (params.has('new')) replaceUrl({ asset: o.anchor.assetId, return: o.returnPath });
    },
    (e) => {
      loadError = e instanceof OpenError ? e.message : `Could not open the project: ${e instanceof Error ? e.message : String(e)}`;
    },
  );

  function replaceUrl(p: Record<string, string>) {
    const url = new URL(location.href);
    url.search = new URLSearchParams(p).toString();
    window.history.replaceState(null, '', url);
  }

  const project = $derived(history?.current ?? null);

  // The player re-reads the project after every edit, undo and redo.
  // Only the project is a dependency (refresh reads the playhead, which changes every frame).
  $effect(() => {
    void project;
    untrack(() => player?.refresh());
  });

  // A deleted selection falls back to the clip under the playhead.
  $effect(() => {
    if (!project || !player) return;
    if (selectedId && project.clips.some((c) => c.id === selectedId)) return;
    const p = player;
    const t = untrack(() => Math.min(p.time, Math.max(0, p.duration - 1)));
    selectedId = locate(project, t)?.clip.id ?? project.clips[0]?.id ?? null;
  });

  function commit(next: Project, key?: string) {
    history?.commit(next, key ?? null);
  }

  function split() {
    if (!project || !player) return;
    commit(splitAt(project, player.time, newId));
  }

  function trim(id: string, edge: Edge, sourceTime: Micros) {
    if (!project || !player) return;
    const next = trimClip(project, id, edge, snapToFrame(sourceTime, project.canvas.fps));
    commit(next, `trim:${id}:${edge}`);
    // Show the frame at the edge being dragged.
    const i = next.clips.findIndex((c) => c.id === id);
    if (i < 0) return;
    let start = 0;
    for (let k = 0; k < i; k++) start += clipLength(next.clips[k]!);
    const clip = next.clips[i]!;
    player.seek(edge === 'start' ? start : start + clipLength(clip) - frameDuration(next.canvas.fps));
  }

  function add(assets: AssetInfo[]) {
    adding = false;
    if (!project || !assets.length) return;
    const at = project.clips.findIndex((c) => c.id === selectedId);
    let next = project;
    let index = at >= 0 ? at + 1 : project.clips.length;
    let firstId: string | null = null;
    for (const a of assets) {
      const clip = newClip(newId(), a);
      firstId ??= clip.id;
      next = insertClip(next, clip, index++);
    }
    commit(next);
    selectedId = firstId;
  }

  async function save() {
    if (!history || saving) return;
    saving = true;
    const snapshot = history.current;
    try {
      await saveProject(snapshot);
      history.markSaved(snapshot);
      flash('Saved to Immich');
    } catch (e) {
      flash(`Not saved: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      saving = false;
    }
  }

  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function flash(message: string) {
    toast = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = ''), 3000);
  }

  function close() {
    if (history?.dirty && !confirm('Leave without saving the changes?')) return;
    location.assign(opened?.returnPath ?? '/');
  }

  function onKey(e: KeyboardEvent) {
    if (!history || !player || !project) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const mod = e.ctrlKey || e.metaKey;
    const frame = frameDuration(project.canvas.fps);
    if (mod && e.key.toLowerCase() === 'z') history[e.shiftKey ? 'redo' : 'undo']();
    else if (mod && e.key.toLowerCase() === 'y') history.redo();
    else if (mod && e.key.toLowerCase() === 's') void save();
    else if (mod) return;
    else if (e.key === ' ' || e.key === 'k') player.toggle();
    else if (e.key === 's') split();
    else if (e.key === 'ArrowLeft') player.seek(player.time - (e.shiftKey ? 1_000_000 : frame));
    else if (e.key === 'ArrowRight') player.seek(player.time + (e.shiftKey ? 1_000_000 : frame));
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId && project.clips.length > 1) commit(removeClip(project, selectedId));
    else return;
    e.preventDefault();
  }

  function onBeforeUnload(e: BeforeUnloadEvent) {
    if (history?.dirty) e.preventDefault();
  }
</script>

<svelte:window onkeydown={onKey} onbeforeunload={onBeforeUnload} />

{#if loadError}
  <div class="center">
    <p>{loadError}</p>
    <button onclick={() => location.assign('/')}>Back to Immich</button>
  </div>
{:else if !history || !player || !project || !opened}
  <div class="center"><p>Opening…</p></div>
{:else}
  <div class="editor">
    <header class="top">
      <button class="icon" onclick={close} aria-label="Close"><Icon path={mdiClose} /></button>
      <span class="title">{opened.anchor.fileName}</span>
      <button class="icon" disabled={!history.canUndo} onclick={() => history?.undo()} aria-label="Undo"><Icon path={mdiUndo} /></button>
      <button class="icon" disabled={!history.canRedo} onclick={() => history?.redo()} aria-label="Redo"><Icon path={mdiRedo} /></button>
      <button class="primary" disabled={!history.dirty || saving} onclick={save}>
        <Icon path={history.dirty ? mdiContentSave : mdiContentSaveCheck} />
        <span>{saving ? 'Saving…' : history.dirty ? 'Save' : 'Saved'}</span>
      </button>
    </header>

    <Preview {player} {project} />

    <div class="transport">
      <button class="icon" onclick={() => (adding = true)} aria-label="Add clips"><Icon path={mdiPlus} /></button>
      <span class="time">{formatTime(player.time)} / {formatTime(player.duration)}</span>
      <button class="play" onclick={() => player?.toggle()} aria-label={player.playing ? 'Pause' : 'Play'}>
        <Icon path={player.playing ? mdiPause : mdiPlay} size={32} />
      </button>
      <span class="time"></span>
      <button class="icon" onclick={split} aria-label="Split at playhead"><Icon path={mdiScissorsCutting} /></button>
    </div>

    <Timeline
      {project}
      time={player.time}
      playing={player.playing}
      {selectedId}
      onseek={(t) => {
        player?.pause();
        player?.seek(t);
      }}
      onselect={(id) => (selectedId = id)}
      ontrim={trim}
      ontrimend={() => {}}
    />

    <ToolPanel {project} {selectedId} onchange={commit} />
  </div>

  {#if adding}
    <AddSheet around={opened.anchor.takenAt} onadd={add} onclose={() => (adding = false)} />
  {/if}
  {#if toast}<div class="toast" role="status">{toast}</div>{/if}
{/if}

<style>
  .editor {
    height: 100%;
    display: flex;
    flex-direction: column;
    padding-top: env(safe-area-inset-top);
    padding-bottom: env(safe-area-inset-bottom);
    padding-left: env(safe-area-inset-left);
    padding-right: env(safe-area-inset-right);
  }
  .top {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    background: var(--panel);
  }
  .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
    font-size: 13px;
  }
  .transport {
    display: grid;
    grid-template-columns: var(--hit) 1fr auto 1fr var(--hit);
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    background: var(--panel);
  }
  .time {
    font-variant-numeric: tabular-nums;
    color: var(--muted);
    font-size: 13px;
  }
  .play {
    width: 56px;
    height: 56px;
    border-radius: 28px;
    padding: 0;
    background: var(--text);
    color: var(--bg);
  }
  .center {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 12px;
    align-items: center;
    justify-content: center;
    padding: 24px;
    text-align: center;
  }
  .toast {
    position: fixed;
    left: 50%;
    bottom: calc(24px + env(safe-area-inset-bottom));
    transform: translateX(-50%);
    background: #000c;
    padding: 10px 16px;
    border-radius: 10px;
    z-index: 20;
  }
</style>
