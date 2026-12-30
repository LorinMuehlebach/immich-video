<script lang="ts">
  import {
    clipLength,
    clipStarts,
    formatTime,
    frameDuration,
    insertClip,
    locate,
    newClip,
    removeClip,
    missingClips,
    missingOverlayCount,
    removeMissing,
    moveClip,
    snapToFrame,
    setAllTransitions,
    addSoundtrack,
    addImageOverlay,
    addTextOverlay,
    overlayStateAt,
    moveOverlay,
    followProjectEnd,
    followTime,
    saveConflict,
    splitOverlay,
    trimOverlay,
    moveSoundtrack,
    removeSoundtrack,
    removeOverlay,
    replaceSoundtrackFile,
    soundtrackAt,
    soundtrackFileKey,
    splitSoundtrack,
    trimSoundtrack,
    updateClip,
    updateSoundtrack,
    setTransition,
    setTransform,
    splitAt,
    stepFrames,
    trimClip,
    type Edge,
    type Micros,
    type Project,
    type Soundtrack,
    SECOND,
  } from '@immich-video/timeline';
  import { untrack } from 'svelte';
  import { mdiAlertOutline, mdiClose, mdiContentSave, mdiContentSaveCheck, mdiExport, mdiPause, mdiPlay, mdiPlus, mdiRedo, mdiScissorsCutting, mdiStepBackward, mdiStepForward, mdiUndo } from '@mdi/js';
  import { loadStored, saveProject, type AssetInfo } from './lib/api.ts';
  import { clearDraft, draftDiffers, pruneDrafts, readDraft, writeDraft, type Draft } from './lib/draft.ts';
  import { History } from './lib/history.svelte.ts';
  import { newId } from './lib/id.ts';
  import { OpenError, open, type Opened } from './lib/open.ts';
  import { MusicFiles } from './lib/music.svelte.ts';
  import { Player } from './lib/player.svelte.ts';
  import AddSheet from './lib/ui/AddSheet.svelte';
  import Icon from './lib/ui/Icon.svelte';
  import Preview from './lib/ui/Preview.svelte';
  import Timeline from './lib/ui/Timeline.svelte';
  import ToolPanel, { type Tab } from './lib/ui/ToolPanel.svelte';

  let opened = $state<Opened | null>(null);
  let loadError = $state('');
  let loadAction = $state<{ label: string; href: string } | null>(null);
  /** What is stored in Immich as far as this editor knows (see saveConflict): set on open and on each save. */
  let base = $state.raw<Opened['base']>({ exists: false, revision: null, replacesDamaged: false });
  /** A draft from an earlier visit with changes that weren't saved, offered for restoring. */
  let draftOffer = $state.raw<Draft | null>(null);
  let history = $state<History | null>(null);
  let player = $state<Player | null>(null);
  let music = $state<MusicFiles | null>(null);
  let selectedId = $state<string | null>(null);
  /** A selected soundtrack (the Music tab shows it); null: the clip `selectedId` is selected. */
  let selectedSoundId = $state<string | null>(null);
  let tab = $state<Tab>('clip');
  /** The overlay the Text tab edits. */
  let selectedOverlayId = $state<string | null>(null);
  let adding = $state(false);
  /** Assets of the project that are gone from Immich (found when it opened). */
  let missing = $state<ReadonlySet<string>>(new Set());
  /** Cropping the selected clip on the picture (Crop tab). */
  let cropping = $state(false);
  /** The crop on the picture keeps the video's shape. */
  let cropLock = $state(true);
  /** The Add sheet picks photos to put over the video (not clips). */
  let addingPhotos = $state(false);
  let exporting = $state(false);
  let saving = $state(false);
  let toast = $state('');

  const params = new URLSearchParams(location.search);
  open(params).then(
    (o) => {
      opened = o;
      missing = o.missing;
      base = o.base;
      pruneDrafts(localStorage);
      const draft = readDraft(localStorage, o.project.anchorAssetId);
      if (draft && draftDiffers(draft, o.project)) draftOffer = draft;
      else if (draft) clearDraft(localStorage, o.project.anchorAssetId);
      const h = new History(o.project, o.saved);
      history = h;
      player = new Player(() => h.current);
      const m = new MusicFiles(o.project.anchorAssetId);
      music = m;
      void m.restore(o.project.soundtracks);
      selectedId = o.project.clips[0]?.id ?? null;
      // A project from a selection lives on its anchor from now on (reload opens the same).
      if (params.has('new')) replaceUrl({ asset: o.anchor.assetId, return: o.returnPath });
    },
    (e) => {
      loadError = e instanceof OpenError ? e.message : `Could not open the project: ${e instanceof Error ? e.message : String(e)}`;
      loadAction = e instanceof OpenError ? (e.action ?? null) : null;
    },
  );

  function replaceUrl(p: Record<string, string>) {
    const url = new URL(location.href);
    url.search = new URLSearchParams(p).toString();
    window.history.replaceState(null, '', url);
  }

  const project = $derived(history?.current ?? null);

  const missingClipCount = $derived(project ? missingClips(project, missing).length : 0);
  const missingPhotoCount = $derived(project ? missingOverlayCount(project, missing) : 0);
  /** Every clip is missing: they can't all be removed (a project needs one). */
  const allClipsMissing = $derived(!!project && missingClipCount === project.clips.length);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const missingText = $derived(
    [missingClipCount ? plural(missingClipCount, 'clip', 'clips') : '', missingPhotoCount ? plural(missingPhotoCount, 'photo over the video', 'photos over the video') : '']
      .filter(Boolean)
      .join(' and '),
  );

  // The player re-reads the project after every edit, undo and redo.
  // Only the project is a dependency (refresh reads the playhead, which changes every frame).
  $effect(() => {
    void project;
    untrack(() => player?.refresh());
  });

  // Soundtracks play when their file is at hand: picked here, or found in this browser.
  $effect(() => {
    const m = music;
    if (!m || !player) return;
    void m.files; // a file came in
    player.setMusic((st) => m.url(st));
  });
  const hasFile = (st: Soundtrack) => !!music && soundtrackFileKey(st) in music.files;

  // The music file picker: to add a song at the playhead, swap a soundtrack's file, or find one again.
  let musicInput = $state<HTMLInputElement>();
  let musicFor: { kind: 'add' } | { kind: 'replace'; id: string } = { kind: 'add' };
  function chooseMusic(mode: typeof musicFor) {
    musicFor = mode;
    musicInput?.click();
  }

  async function pickMusic(file: File) {
    if (!music || !history || !player) return;
    try {
      const info = await music.use(file);
      const current = history.current;
      const key = soundtrackFileKey(info);
      if (musicFor.kind === 'replace') {
        const st = current.soundtracks.find((s) => s.id === (musicFor as { id: string }).id);
        // Picking the same song again (on another device) keeps everything as it is.
        if (st && soundtrackFileKey(st) !== key) commit(replaceSoundtrackFile(current, st.id, info));
        return;
      }
      const id = newId();
      // At the playhead; at the start when the playhead is at the end.
      const at = player.time >= player.duration - SECOND ? 0 : player.time;
      commit(addSoundtrack(current, info, at, id));
      selectSound(id);
    } catch (e) {
      flash(`Can’t use this file: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  function selectSound(id: string | null) {
    selectedSoundId = id;
    if (id) tab = 'music';
  }

  function setTab(next: Tab) {
    tab = next;
    if (next !== 'crop') cropping = false;
    if (next !== 'music') selectedSoundId = null;
  }

  /** Selects an overlay; when it isn't showing at the playhead, goes to where it is fully in. */
  function selectOverlay(id: string | null) {
    // Already selected (e.g. the click that ends a drag on the timeline): leave the playhead.
    const again = id !== null && id === selectedOverlayId && tab === 'text';
    selectedOverlayId = id;
    if (id) {
      tab = 'text';
      selectedSoundId = null;
    }
    const o = project?.overlays.find((x) => x.id === id);
    if (!o || !player || again) return;
    const state = overlayStateAt(o, player.time);
    if (!state || state.opacity < o.opacity) {
      player.pause();
      player.seek(Math.min(o.start + o.in.duration, Math.round((o.start + o.end) / 2)));
    }
  }

  /** Crops the selected clip on the picture: pauses, and shows that clip when the playhead is elsewhere. */
  function startCropping(on: boolean) {
    cropping = on;
    if (!on || !project || !player) return;
    player.pause();
    const i = project.clips.findIndex((c) => c.id === selectedId);
    if (i < 0) return;
    const start = clipStarts(project)[i]!;
    const end = start + clipLength(project.clips[i]!);
    if (player.time < start || player.time >= end) player.seek(Math.round((start + end) / 2));
  }

  // Cropping ends with the Crop tab, and follows the selection to another clip (showing it).
  $effect(() => {
    if (tab !== 'crop') cropping = false;
  });
  $effect(() => {
    void selectedId;
    if (untrack(() => cropping)) untrack(() => startCropping(true));
  });

  function startExport() {
    player?.pause();
    if (missingClipCount) {
      flash('Remove the clips whose files are gone first (see above).');
      return;
    }
    exporting = true;
  }

  function addText() {
    if (!project) return;
    const id = newId();
    player?.pause();
    commit(addTextOverlay(project, id));
    selectOverlay(id);
  }

  function addPhotos(assets: AssetInfo[]) {
    addingPhotos = false;
    if (!project || !assets.length) return;
    let next = project;
    let last: string | null = null;
    for (const a of assets) {
      last = newId();
      next = addImageOverlay(next, { assetId: a.assetId, width: a.width ?? 1, height: a.height ?? 1 }, last);
    }
    player?.pause();
    commit(next);
    selectOverlay(last);
  }

  // A removed overlay (delete, undo) isn't selected any more.
  $effect(() => {
    if (project && selectedOverlayId && !project.overlays.some((o) => o.id === selectedOverlayId)) selectedOverlayId = null;
  });

  // A removed soundtrack (delete, undo) isn't selected any more.
  $effect(() => {
    if (project && selectedSoundId && !project.soundtracks.some((s) => s.id === selectedSoundId)) selectedSoundId = null;
  });

  // A deleted selection falls back to the clip under the playhead.
  $effect(() => {
    if (!project || !player) return;
    if (selectedId && project.clips.some((c) => c.id === selectedId)) return;
    const p = player;
    const t = untrack(() => Math.min(p.time, Math.max(0, p.duration - 1)));
    selectedId = locate(project, t)?.clip.id ?? project.clips[0]?.id ?? null;
  });

  /**
   * An edit from the tools. Colour and crop edits pause playback first: each one redraws the
   * picture, and doing that while the videos play makes playback stutter.
   */
  function toolChange(next: Project, key?: string) {
    if (tab === 'color' || tab === 'crop') player?.pause();
    following(() => commit(next, key));
  }

  /**
   * Runs `change` (an edit from the tools, an undo or redo) and keeps the picture: when it moves or
   * stretches clips (a speed, a photo's length, a transition), the playhead follows the frame.
   */
  function following(change: () => void) {
    const before = history?.current;
    change();
    if (player && before && history) {
      const t = followTime(before, history.current, player.time);
      if (t !== player.time) player.seek(t);
    }
  }

  function commit(next: Project, key?: string) {
    // Titles over the whole video stay over the whole video when the clips change.
    if (history) next = followProjectEnd(history.current, next);
    history?.commit(next, key ?? null);
  }

  /** Splits the selected overlay (on the Text tab) or soundtrack at the playhead, or else the clip there. */
  function split() {
    if (!project || !player) return;
    const o = tab === 'text' && selectedOverlayId ? project.overlays.find((x) => x.id === selectedOverlayId) : null;
    if (o && player.time > o.start && player.time < o.end) {
      commit(splitOverlay(project, o.id, player.time, newId()));
      return;
    }
    const st = selectedSoundId ? project.soundtracks.find((s) => s.id === selectedSoundId) : null;
    if (st && soundtrackAt({ ...project, soundtracks: [st] }, player.time)) commit(splitSoundtrack(project, st.id, player.time, newId()));
    else commit(splitAt(project, player.time, newId));
  }

  function deleteSelected() {
    if (!project) return;
    if (tab === 'text') {
      if (selectedOverlayId) commit(removeOverlay(project, selectedOverlayId));
      return;
    }
    if (selectedSoundId) commit(removeSoundtrack(project, selectedSoundId));
    else if (selectedId && project.clips.length > 1) commit(removeClip(project, selectedId));
  }

  function trim(id: string, edge: Edge, sourceTime: Micros) {
    if (!project || !player) return;
    const next = trimClip(project, id, edge, snapToFrame(sourceTime, project.canvas.fps));
    commit(next, `trim:${id}:${edge}`);
    // Show the frame at the edge being dragged.
    const i = next.clips.findIndex((c) => c.id === id);
    if (i < 0) return;
    const start = clipStarts(next)[i]!;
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

  // The draft: written shortly after each change while there are unsaved ones (not while an older
  // draft waits to be restored or discarded), removed once saved.
  let draftTimer: ReturnType<typeof setTimeout> | undefined;
  function writeDraftNow() {
    clearTimeout(draftTimer);
    if (history?.dirty && !draftOffer) writeDraft(localStorage, history.current, base.revision);
  }
  $effect(() => {
    const h = history;
    if (!h || draftOffer) return;
    const current = h.current;
    clearTimeout(draftTimer);
    if (!h.dirty) clearDraft(localStorage, current.anchorAssetId);
    else draftTimer = setTimeout(writeDraftNow, 400);
  });

  function restoreDraft() {
    const d = draftOffer;
    if (!d || !history) return;
    draftOffer = null;
    commit(d.project);
    void music?.restore(d.project.soundtracks);
    if (!d.project.clips.some((c) => c.id === selectedId)) selectedId = d.project.clips[0]?.id ?? null;
  }

  function discardDraft() {
    if (!draftOffer) return;
    clearDraft(localStorage, draftOffer.project.anchorAssetId);
    draftOffer = null;
  }

  async function save() {
    if (!history || saving) return;
    saving = true;
    const snapshot = history.current;
    try {
      // Never over a project saved elsewhere since this one was read, without asking; never over
      // one this version can't read (unless the user chose to start over on a damaged one).
      const now = await loadStored(snapshot.anchorAssetId);
      const conflict = saveConflict(base, now);
      if (conflict === 'unreadable' && !(base.replacesDamaged && now.kind === 'unreadable' && now.reason === 'damaged')) {
        flash(
          now.kind === 'unreadable' && now.reason === 'newer'
            ? 'Not saved: a newer version of the editor saved this project meanwhile. Reload the page.'
            : 'Not saved: the project in Immich can’t be read. Reload the page.',
          8000,
        );
        return;
      }
      if (conflict === 'changed' && !confirm('This project was saved in Immich since you opened it (on another device or in another tab). Replace that with yours?')) {
        flash('Not saved. Your changes stay in this browser until you save.', 6000);
        return;
      }
      const revision = newId();
      await saveProject(snapshot, revision);
      base = { exists: true, revision, replacesDamaged: false };
      history.markSaved(snapshot);
      flash('Saved to Immich');
    } catch (e) {
      flash(`Not saved: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      saving = false;
    }
  }

  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function flash(message: string, ms = 3000) {
    toast = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = ''), ms);
  }

  function close() {
    if (history?.dirty && !confirm('Leave without saving the changes?')) return;
    location.assign(opened?.returnPath ?? '/');
  }

  /** Pauses and moves the playhead `n` whole frames of the project's frame rate. */
  function stepFrame(n: number) {
    if (!player || !project) return;
    player.pause();
    player.seek(stepFrames(player.time, n, project.canvas.fps));
  }

  function onKey(e: KeyboardEvent) {
    if (!history || !player || !project) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') following(() => history?.[e.shiftKey ? 'redo' : 'undo']());
    else if (mod && e.key.toLowerCase() === 'y') following(() => history?.redo());
    else if (mod && e.key.toLowerCase() === 's') void save();
    else if (mod) return;
    else if (e.key === 'Escape' && cropping) cropping = false;
    else if (e.key === ' ' || e.key === 'k') player.toggle();
    else if (e.key === 's') split();
    else if (e.key === 'ArrowLeft' && e.shiftKey) player.seek(player.time - SECOND);
    else if (e.key === 'ArrowRight' && e.shiftKey) player.seek(player.time + SECOND);
    else if (e.key === 'ArrowLeft') stepFrame(-1);
    else if (e.key === 'ArrowRight') stepFrame(1);
    else if (e.key === ',') stepFrame(-1);
    else if (e.key === '.') stepFrame(1);
    else if (e.key === 'Delete' || e.key === 'Backspace') deleteSelected();
    else return;
    e.preventDefault();
  }

  function onBeforeUnload(e: BeforeUnloadEvent) {
    writeDraftNow();
    if (history?.dirty) e.preventDefault();
  }
</script>

<svelte:window onkeydown={onKey} onbeforeunload={onBeforeUnload} onpagehide={writeDraftNow} />
<!-- Phones may drop a page in the background without warning: write the draft when it's hidden. -->
<svelte:document onvisibilitychange={() => document.visibilityState === 'hidden' && writeDraftNow()} />

{#if loadError}
  <div class="center">
    <p>{loadError}</p>
    <div class="actions">
      {#if loadAction}<button onclick={() => loadAction && location.assign(loadAction.href)}>{loadAction.label}</button>{/if}
      <button onclick={() => location.assign('/')}>Back to Immich</button>
    </div>
  </div>
{:else if !history || !player || !project || !opened}
  <div class="center"><p>Opening…</p></div>
{:else}
  <div class="editor">
    <header class="top">
      <button class="icon" onclick={close} aria-label="Close"><Icon path={mdiClose} /></button>
      <span class="title">{opened.anchor.fileName}</span>
      <button class="icon" disabled={!history.canUndo} onclick={() => following(() => history?.undo())} aria-label="Undo"><Icon path={mdiUndo} /></button>
      <button class="icon" disabled={!history.canRedo} onclick={() => following(() => history?.redo())} aria-label="Redo"><Icon path={mdiRedo} /></button>
      <button class="primary" disabled={!history.dirty || saving} onclick={save}>
        <Icon path={history.dirty ? mdiContentSave : mdiContentSaveCheck} />
        <span>{saving ? 'Saving…' : history.dirty ? 'Save' : 'Saved'}</span>
      </button>
      <button class="primary" onclick={startExport} aria-label="Export" title="Export the video">
        <Icon path={mdiExport} /><span class="wide">Export</span>
      </button>
    </header>

    {#if draftOffer || missingText}
      <div class="alerts">
        {#if draftOffer}
          <div class="banner draft" role="alert">
            <Icon path={mdiAlertOutline} size={20} />
            <span
              >Changes from {new Date(draftOffer.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} weren’t saved; they are kept in this
              browser.{base.exists && draftOffer.base !== base.revision ? ' The project in Immich was saved since then.' : ''}</span
            >
            <button onclick={restoreDraft}>Restore</button>
            <button onclick={discardDraft}>Discard</button>
          </div>
        {/if}
      {#if missingText}
        <div class="banner missing" role="alert">
          <Icon path={mdiAlertOutline} size={20} />
          <span
            >{missingText} {missingClipCount + missingPhotoCount === 1 ? 'uses a file' : 'use files'} that {missingClipCount + missingPhotoCount === 1
              ? 'isn’t'
              : 'aren’t'} in Immich any more (deleted, or in the trash).{allClipsMissing ? ' Add other clips before removing them.' : ''}</span
          >
          <button disabled={allClipsMissing && !missingPhotoCount} onclick={() => project && commit(removeMissing(project, missing))}>Remove</button>
        </div>
      {/if}
      </div>
    {/if}
    <main class="stage" style:--aspect={project.canvas.width / project.canvas.height}>
      <Preview
        {player}
        {project}
        selectedOverlayId={tab === 'text' ? selectedOverlayId : null}
        onselectoverlay={selectOverlay}
        onchange={(next, key) => commit(next, key)}
        guides={tab === 'text'}
        cropClipId={cropping && tab === 'crop' ? selectedId : null}
        {cropLock}
        oncrop={(id, crop, key) => project && commit(setTransform(project, id, { crop }), key)}
        oncropdone={() => (cropping = false)}
      />

      <div class="transport">
        <button class="icon" onclick={() => (adding = true)} aria-label="Add clips"><Icon path={mdiPlus} /></button>
        <span class="time"><span>{formatTime(player.time, 2)}</span><span class="dur">{` / ${formatTime(player.duration)}`}</span></span>
        <button class="icon" onclick={() => stepFrame(-1)} aria-label="Previous frame" title="Previous frame (←)"><Icon path={mdiStepBackward} /></button>
        <button class="play" onclick={() => player?.toggle()} aria-label={player.playing ? 'Pause' : 'Play'}>
          <Icon path={player.playing ? mdiPause : mdiPlay} size={32} />
        </button>
        <button class="icon" onclick={() => stepFrame(1)} aria-label="Next frame" title="Next frame (→)"><Icon path={mdiStepForward} /></button>
        <span class="time"></span>
        <button class="icon" onclick={split} aria-label="Split at playhead"><Icon path={mdiScissorsCutting} /></button>
      </div>
    </main>

    <!-- Phones: the timeline and the tools scroll together under the fixed picture and transport. -->
    <div class="lower">
      <div class="tl">
        <Timeline
          {project}
          time={player.time}
          playing={player.playing}
          {selectedId}
          onseek={(t) => {
            player?.pause();
            player?.seek(t);
          }}
          onselect={(id) => {
            selectedId = id;
            selectedSoundId = null;
            if (tab === 'music' || tab === 'text') tab = 'clip';
          }}
          {selectedSoundId}
          peaks={music?.peaks ?? {}}
          {hasFile}
          onselectsound={selectSound}
          onselectclipsound={(id) => {
            selectedId = id;
            selectedSoundId = null;
            tab = 'audio';
          }}
          onsoundmove={(id, start) => project && commit(moveSoundtrack(project, id, start), `smove:${id}`)}
          onsoundtrim={(id, edge, t) => project && commit(trimSoundtrack(project, id, edge, t), `strim:${id}:${edge}`)}
          onsoundfade={(id, which, length) => project && commit(updateSoundtrack(project, id, { [which]: length }), `s${which}:${id}`)}
          onclipfade={(id, which, length) =>
            project && commit(updateClip(project, id, (c) => ({ ...c, audio: { ...c.audio, [which]: length } })), `${which.toLowerCase()}:${id}`)}
          onaddmusic={() => chooseMusic({ kind: 'add' })}
          selectedOverlayId={tab === 'text' ? selectedOverlayId : null}
          onselectoverlay={selectOverlay}
          onoverlaymove={(id, start) => project && commit(moveOverlay(project, id, start), `omove:${id}`)}
          onoverlaytrim={(id, edge, t) => project && commit(trimOverlay(project, id, edge, t), `otrim:${id}:${edge}`)}
          onaddtext={addText}
          {missing}
          onmoveclip={(id, to) => {
            if (!project) return;
            commit(moveClip(project, id, to));
            selectedId = id;
            selectedSoundId = null;
          }}
          ontrim={trim}
          ontrimend={() => {}}
          ontransition={(id, t, key) => project && commit(setTransition(project, id, t), key)}
          ontransitionall={(t) => project && commit(setAllTransitions(project, t))}
        />
      </div>

      <aside class="side">
      <ToolPanel
        {project}
        {selectedId}
        {selectedSoundId}
        {tab}
        ontab={setTab}
        onchange={toolChange}
        {hasFile}
        onselectsound={selectSound}
        onaddmusic={() => chooseMusic({ kind: 'add' })}
        onreplacemusic={(id) => chooseMusic({ kind: 'replace', id })}
        {player}
        {selectedOverlayId}
        onselectoverlay={selectOverlay}
        onaddtext={addText}
        onaddphoto={() => (addingPhotos = true)}
        {cropping}
        oncropping={startCropping}
        {cropLock}
        oncroplock={(on) => (cropLock = on)}
      />
      </aside>
    </div>
  </div>

  {#if exporting}
    <!-- Loaded when first opened: the encoder library is most of the editor's code. -->
    {#await import('./lib/ui/ExportSheet.svelte') then { default: ExportSheet }}
      <ExportSheet
        {project}
        anchorName={opened.anchor.fileName}
        music={() => music?.blobs(project?.soundtracks ?? []) ?? new Map()}
        onsaved={() => {
          // The export is made from what is on screen: store that project too, so they match.
          if (history?.dirty) void save();
        }}
        onclose={() => (exporting = false)}
      />
    {/await}
  {/if}
  <input
    type="file"
    accept="audio/*"
    hidden
    bind:this={musicInput}
    onchange={(e) => {
      const file = e.currentTarget.files?.[0];
      e.currentTarget.value = '';
      if (file) void pickMusic(file);
    }}
  />
  {#if adding}
    <AddSheet around={opened.anchor.takenAt} onadd={add} onclose={() => (adding = false)} />
  {/if}
  {#if addingPhotos}
    <AddSheet photos around={opened.anchor.takenAt} onadd={addPhotos} onclose={() => (addingPhotos = false)} />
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
  /* Phones: one column. The picture and the transport stay put at the top; the timeline and the
     tools under them scroll up and down together. Laptops and tablets held sideways: the tools in
     a column on the right, only the timeline under the picture. */
  /* The picture as tall as the video's shape needs at the full width (plus the transport, 64 px),
     at most half the screen: a landscape video leaves the tools more room than a portrait one. */
  .stage {
    flex: none;
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    height: min(50dvh, calc(100vw / var(--aspect, 1) + 64px));
  }
  .lower {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .side {
    display: contents;
  }
  @media (min-width: 900px) and (orientation: landscape) {
    .editor {
      display: grid;
      grid-template-columns: minmax(0, 1fr) clamp(320px, 28vw, 420px);
      grid-template-rows: auto auto minmax(0, 1fr) auto;
      grid-template-areas:
        'top top'
        'warn warn'
        'stage side'
        'tl side';
    }
    .top {
      grid-area: top;
    }
    .stage {
      grid-area: stage;
      display: flex;
      flex-direction: column;
      height: auto;
      min-height: 0;
      min-width: 0;
    }
    .lower {
      display: contents;
    }
    .tl {
      grid-area: tl;
      min-width: 0;
    }
    .side {
      grid-area: side;
      display: flex;
      flex-direction: column;
      min-height: 0;
      border-left: 1px solid var(--line);
      background: var(--panel);
    }
  }
  .top {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    background: var(--panel);
  }
  /* The Export button's label shows where there is room for it. */
  .wide {
    display: none;
  }
  @media (min-width: 600px) {
    .wide {
      display: inline;
    }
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
    grid-template-columns: var(--hit) 1fr var(--hit) auto var(--hit) 1fr var(--hit);
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    background: var(--panel);
  }
  .time {
    font-variant-numeric: tabular-nums;
    color: var(--muted);
    font-size: 13px;
    white-space: nowrap;
  }
  /* Narrow phones: the length goes under the time (on one line it wrapped into three). */
  @media (max-width: 480px) {
    .transport {
      gap: 4px;
    }
    .time {
      display: flex;
      flex-direction: column;
      line-height: 1.25;
    }
    .dur {
      font-size: 11px;
    }
  }
  .play {
    width: 56px;
    height: 56px;
    border-radius: 28px;
    padding: 0;
    background: var(--text);
    color: var(--bg);
  }
  .center .actions {
    display: flex;
    gap: 8px;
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
  .banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px 6px 12px;
    font-size: 13px;
    background: #4a3a10;
    color: #ffe2a8;
  }
  .banner.draft {
    background: #1d3a5c;
    color: #cfe3ff;
  }
  .banner span {
    flex: 1;
  }
  .banner button {
    min-height: 32px;
    padding: 4px 12px;
    font-size: 13px;
  }
  @media (min-width: 900px) and (orientation: landscape) {
    .alerts {
      grid-area: warn;
    }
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
