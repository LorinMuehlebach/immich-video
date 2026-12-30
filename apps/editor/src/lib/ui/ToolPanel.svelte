<script lang="ts" module>
  export type Tab = 'clip' | 'crop' | 'color' | 'audio' | 'music' | 'text';
</script>

<script lang="ts">
  // The tools for the selected clip: Clip (order, delete, speed), Crop & rotate, Colour, Audio;
  // Text: titles, captions and photos over the video (OverlayPanel);
  // and Music: the songs on the music lanes (the selected one's volume, fades and start in the
  // song) and how they mix with the clips' sound. Every change goes through `onchange` with a
  // coalescing key, so one slider drag is one undo step.
  import {
    applyColorToAll,
    clipLength,
    cropForAspect,
    formatTime,
    moveClip,
    neutralColor,
    removeClip,
    rotateQuarter,
    setCanvasAspect,
    MIN_CLIP,
    removeSoundtrack,
    setClipsVolume,
    soundtrackLength,
    updateSoundtrack,
    type Soundtrack,
    setSpeed,
    SPEEDS,
    setTransform,
    updateClip,
    type Project,
    SECOND,
  } from '@immich-video/timeline';
  import {
    mdiArrowLeftBold,
    mdiArrowRightBold,
    mdiCropRotate,
    mdiCrop,
    mdiLock,
    mdiLockOpenVariant,
    mdiDeleteOutline,
    mdiFilmstrip,
    mdiFlipHorizontal,
    mdiFormatText,
    mdiMusicNote,
    mdiMusicNotePlus,
    mdiSwapHorizontal,
    mdiPaletteOutline,
    mdiRotateLeft,
    mdiRotateRight,
    mdiVolumeHigh,
    mdiVolumeOff,
  } from '@mdi/js';
  import { thumbnailUrl } from '../api.ts';
  import type { LookPreview } from '../look-thumbs.ts';
  import type { Player } from '../player.svelte.ts';
  import Icon from './Icon.svelte';
  import ColorPanel from './ColorPanel.svelte';
  import Slider from './Slider.svelte';
  import OverlayPanel from './OverlayPanel.svelte';

  let {
    project,
    selectedId,
    selectedSoundId,
    tab,
    ontab,
    onchange,
    hasFile,
    onselectsound,
    onaddmusic,
    onreplacemusic,
    player = null,
    selectedOverlayId = null,
    onselectoverlay = () => {},
    onaddtext = () => {},
    onaddphoto = () => {},
    cropping = false,
    oncropping = () => {},
    cropLock = true,
    oncroplock = () => {},
  }: {
    project: Project;
    selectedId: string | null;
    selectedSoundId: string | null;
    tab: Tab;
    ontab: (tab: Tab) => void;
    onchange: (next: Project, key?: string) => void;
    /** The soundtrack's file is on this device. */
    hasFile: (st: Soundtrack) => boolean;
    onselectsound: (id: string) => void;
    /** Pick a song to add at the playhead. */
    onaddmusic: () => void;
    /** Pick a file for soundtrack `id`: another song, or its own file again on this device. */
    onreplacemusic: (id: string) => void;
    /** For the look thumbnails (the clip's frame at the playhead). */
    player?: Player | null;
    selectedOverlayId?: string | null;
    onselectoverlay?: (id: string) => void;
    /** Add a text at the playhead. */
    onaddtext?: () => void;
    /** Pick photos from Immich to put over the video at the playhead. */
    onaddphoto?: () => void;
    /** Cropping the selected clip on the picture. */
    cropping?: boolean;
    oncropping?: (on: boolean) => void;
    /** The crop on the picture keeps the video's shape. */
    cropLock?: boolean;
    oncroplock?: (on: boolean) => void;
  } = $props();

  const index = $derived(project.clips.findIndex((c) => c.id === selectedId));
  const clip = $derived(index >= 0 ? project.clips[index]! : null);

  const ASPECTS: { label: string; value: number | null }[] = [
    { label: 'Original', value: null },
    { label: '16:9', value: 16 / 9 },
    { label: '9:16', value: 9 / 16 },
    { label: '1:1', value: 1 },
    { label: '4:5', value: 4 / 5 },
  ];


  const sound = $derived(project.soundtracks.find((s) => s.id === selectedSoundId) ?? null);
  /** The clips' own sound level, as the first video clip has it. */
  const originalVolume = $derived(project.clips.find((c) => c.kind === 'video')?.audio.volume ?? 1);
  const percent = (v: number) => `${Math.round(v)} %`;
  const seconds = (v: number) => `${v.toFixed(1)} s`;

  const canvasAspect = $derived(project.canvas.width / project.canvas.height);

  const lookPreview = $derived.by((): LookPreview | undefined => {
    const p = player;
    const c = clip;
    if (!p || !c) return undefined;
    return {
      clipId: c.id,
      transform: c.transform,
      aspect: canvasAspect,
      // Only while paused: playing would redraw the thumbnails every frame.
      tick: p.playing ? -1 : p.tick,
      frame: () => p.frameOf(c.id),
      still: thumbnailUrl(c.assetId, 'preview'),
    };
  });
  const sameAspect = (a: number) => Math.abs(a - canvasAspect) < 0.01;
</script>

<nav class="tabs" aria-label="Tools">
  <button class:active={tab === 'clip'} onclick={() => ontab('clip')}><Icon path={mdiFilmstrip} /><span>Clip</span></button>
  <button class:active={tab === 'crop'} onclick={() => ontab('crop')}><Icon path={mdiCropRotate} /><span>Crop</span></button>
  <button class:active={tab === 'color'} onclick={() => ontab('color')}><Icon path={mdiPaletteOutline} /><span>Colour</span></button>
  <button class:active={tab === 'audio'} onclick={() => ontab('audio')}><Icon path={mdiVolumeHigh} /><span>Audio</span></button>
  <button class:active={tab === 'text'} onclick={() => ontab('text')}><Icon path={mdiFormatText} /><span>Text</span></button>
  <button class:active={tab === 'music'} onclick={() => ontab('music')}><Icon path={mdiMusicNote} /><span>Music</span></button>
</nav>

<section class="panel">
  {#if tab === 'text'}
    <OverlayPanel
      {project}
      selectedId={selectedOverlayId}
      time={player?.time ?? 0}
      {onchange}
      onselect={onselectoverlay}
      {onaddtext}
      {onaddphoto}
    />
  {:else if tab === 'music'}
    {#if !project.soundtracks.length}
      <p class="hint">Add songs from this device. Each sits on a music lane under the clips: move it, trim it and fade it there.</p>
      <div class="row center">
        <button class="primary" onclick={onaddmusic}><Icon path={mdiMusicNotePlus} /><span>Add music</span></button>
      </div>
    {:else}
      <div class="songs" role="listbox" aria-label="Music">
        {#each project.soundtracks as st (st.id)}
          <button class="song-row" class:active={st.id === selectedSoundId} role="option" aria-selected={st.id === selectedSoundId} onclick={() => onselectsound(st.id)}>
            <Icon path={mdiMusicNote} size={18} />
            <span class="name" title={st.name}>{st.name}</span>
            <span class="when">{formatTime(st.start)}–{formatTime(st.start + soundtrackLength(st))}</span>
            {#if !hasFile(st)}<span class="missing">not here</span>{/if}
          </button>
        {/each}
      </div>
      <div class="row">
        <button onclick={onaddmusic}><Icon path={mdiMusicNotePlus} /><span>Add at playhead</span></button>
      </div>
      {#if sound}
        {@const st = sound}
        {@const maxFade = Math.max(Math.min(10, soundtrackLength(st) / SECOND), st.fadeIn / SECOND, st.fadeOut / SECOND)}
        <div class="row">
          <span class="info name" title={st.name}>{st.name} · {formatTime(st.duration, 0)}</span>
          <button onclick={() => onreplacemusic(st.id)} aria-label="Replace music" title="Replace music"><Icon path={mdiSwapHorizontal} /></button>
          <button class="danger" onclick={() => onchange(removeSoundtrack(project, st.id))} aria-label="Remove music" title="Remove music"
            ><Icon path={mdiDeleteOutline} /></button
          >
        </div>
        {#if !hasFile(st)}
          <p class="warn">
            This song stays on the device it was added on. <button onclick={() => onreplacemusic(st.id)}>Pick “{st.name}”</button> on this device to hear it.
          </p>
        {/if}
        <Slider
          label="Volume"
          value={st.volume * 100}
          min={0}
          max={200}
          reset={100}
          format={percent}
          oninput={(v) => onchange(updateSoundtrack(project, st.id, { volume: v / 100 }), `svolume:${st.id}`)}
        />
        <Slider
          label="Start in song"
          value={st.in / SECOND}
          min={0}
          max={Math.max(0, (st.duration - MIN_CLIP) / SECOND)}
          step={0.1}
          format={(v) => formatTime(v * SECOND)}
          oninput={(v) => onchange(updateSoundtrack(project, st.id, { in: Math.round(v * SECOND) }), `sin:${st.id}`)}
        />
        <Slider
          label="Fade in"
          value={st.fadeIn / SECOND}
          min={0}
          max={maxFade}
          step={0.1}
          format={seconds}
          oninput={(v) => onchange(updateSoundtrack(project, st.id, { fadeIn: Math.round(v * SECOND) }), `sfadeIn:${st.id}`)}
        />
        <Slider
          label="Fade out"
          value={st.fadeOut / SECOND}
          min={0}
          max={maxFade}
          step={0.1}
          format={seconds}
          oninput={(v) => onchange(updateSoundtrack(project, st.id, { fadeOut: Math.round(v * SECOND) }), `sfadeOut:${st.id}`)}
        />
      {:else}
        <p class="hint small">Tap a song here or on its lane to change it.</p>
      {/if}
    {/if}
    <Slider
      label="Original sound"
      value={originalVolume * 100}
      min={0}
      max={200}
      reset={100}
      format={percent}
      oninput={(v) => onchange(setClipsVolume(project, v / 100), 'clips:volume')}
    />
    <p class="hint small">“Original sound” sets every clip’s volume; set single clips in Audio, or with the knobs on a clip’s sound in the timeline.</p>
  {:else if !clip}
    <p class="hint">Tap a clip in the timeline to edit it.</p>
  {:else if tab === 'clip'}
    <div class="row">
      <button disabled={index === 0} onclick={() => onchange(moveClip(project, clip.id, index - 1))} aria-label="Move left"><Icon path={mdiArrowLeftBold} /></button>
      <button disabled={index === project.clips.length - 1} onclick={() => onchange(moveClip(project, clip.id, index + 1))} aria-label="Move right"
        ><Icon path={mdiArrowRightBold} /></button
      >
      <span class="info">{clip.kind === 'image' ? 'Photo' : 'Video'} · {formatTime(clipLength(clip))}</span>
      <button class="danger" disabled={project.clips.length < 2} onclick={() => onchange(removeClip(project, clip.id))} aria-label="Delete clip"
        ><Icon path={mdiDeleteOutline} /></button
      >
    </div>
    {#if clip.kind === 'video'}
      <div class="label">Speed</div>
      <div class="chips" role="group" aria-label="Speed">
        {#each SPEEDS as s (s)}
          <button class:active={clip.speed === s} onclick={() => onchange(setSpeed(project, clip.id, s))}>{s}×</button>
        {/each}
      </div>
    {/if}
    {#if clip.kind === 'image'}
      <Slider
        label="Show for"
        value={clipLength(clip) / SECOND}
        min={0.5}
        max={15}
        step={0.1}
        reset={3}
        format={(v) => `${v.toFixed(1)} s`}
        oninput={(v) => onchange(updateClip(project, clip.id, (c) => ({ ...c, in: 0, out: Math.round(v * SECOND) })), `len:${clip.id}`)}
      />
    {/if}
  {:else if tab === 'crop'}
    <div class="row">
      <button onclick={() => onchange(rotateQuarter(project, clip.id, -1))} aria-label="Rotate left"><Icon path={mdiRotateLeft} /></button>
      <button onclick={() => onchange(rotateQuarter(project, clip.id, 1))} aria-label="Rotate right"><Icon path={mdiRotateRight} /></button>
      <button class:active={clip.transform.flipH} onclick={() => onchange(setTransform(project, clip.id, { flipH: !clip.transform.flipH }))} aria-label="Flip"
        ><Icon path={mdiFlipHorizontal} /></button
      >
    </div>
    <Slider
      label="Straighten"
      value={clip.transform.straighten}
      min={-45}
      max={45}
      step={0.1}
      format={(v) => `${v.toFixed(1)}°`}
      oninput={(v) => onchange(setTransform(project, clip.id, { straighten: v }), `straighten:${clip.id}`)}
    />
    <div class="label">Crop this clip</div>
    <div class="row">
      <button class:active={cropping} onclick={() => oncropping(!cropping)}><Icon path={mdiCrop} /><span>{cropping ? 'Done' : 'Crop on the picture'}</span></button>
      {#if cropping}
        <button class:active={cropLock} onclick={() => oncroplock(!cropLock)} title="The crop keeps the shape of the video format"
          ><Icon path={cropLock ? mdiLock : mdiLockOpenVariant} /><span>Video's shape</span></button
        >
      {/if}
    </div>
    {#if cropping && clip.transform.straighten !== 0}<p class="hint">The picture shows before straightening.</p>{/if}
    <div class="chips">
      {#each ASPECTS as a (a.label)}
        <button onclick={() => onchange(setTransform(project, clip.id, { crop: cropForAspect(clip, a.value) }))}>{a.label}</button>
      {/each}
    </div>
    <div class="label">Video format</div>
    <div class="chips">
      {#each ASPECTS as a (a.label)}
        <button class:active={a.value !== null && sameAspect(a.value)} onclick={() => onchange(setCanvasAspect(project, a.value))}>{a.label}</button>
      {/each}
    </div>
  {:else if tab === 'color'}
    <ColorPanel color={clip.color} preview={lookPreview} onchange={(next, key) => onchange(updateClip(project, clip.id, (c) => ({ ...c, color: next })), key && `${key}:${clip.id}`)} />
    <div class="row">
      <button onclick={() => onchange(updateClip(project, clip.id, (c) => ({ ...c, color: neutralColor() })))}>Reset</button>
      <button onclick={() => onchange(applyColorToAll(project, clip.id))}>Apply to all clips</button>
    </div>
  {:else if tab === 'audio'}
    {#if clip.kind !== 'video'}
      <p class="hint">Photos have no sound.</p>
    {:else}
      {@const maxFade = Math.max(Math.min(5, clipLength(clip) / SECOND / 2), clip.audio.fadeIn / SECOND, clip.audio.fadeOut / SECOND)}
      <div class="row">
        <button
          class:active={clip.audio.muted}
          onclick={() => onchange(updateClip(project, clip.id, (c) => ({ ...c, audio: { ...c.audio, muted: !c.audio.muted } })))}
          aria-label={clip.audio.muted ? 'Unmute' : 'Mute'}
          ><Icon path={clip.audio.muted ? mdiVolumeOff : mdiVolumeHigh} /><span>{clip.audio.muted ? 'Muted' : 'Sound on'}</span></button
        >
      </div>
      <Slider
        label="Volume"
        value={clip.audio.volume * 100}
        min={0}
        max={200}
        step={1}
        reset={100}
        format={(v) => `${Math.round(v)} %`}
        oninput={(v) => onchange(updateClip(project, clip.id, (c) => ({ ...c, audio: { ...c.audio, volume: v / 100 } })), `vol:${clip.id}`)}
      />
      <Slider
        label="Fade in"
        value={clip.audio.fadeIn / SECOND}
        min={0}
        max={maxFade}
        step={0.1}
        format={(v) => `${v.toFixed(1)} s`}
        oninput={(v) => onchange(updateClip(project, clip.id, (c) => ({ ...c, audio: { ...c.audio, fadeIn: Math.round(v * SECOND) } })), `fadein:${clip.id}`)}
      />
      <Slider
        label="Fade out"
        value={clip.audio.fadeOut / SECOND}
        min={0}
        max={maxFade}
        step={0.1}
        format={(v) => `${v.toFixed(1)} s`}
        oninput={(v) => onchange(updateClip(project, clip.id, (c) => ({ ...c, audio: { ...c.audio, fadeOut: Math.round(v * SECOND) } })), `fadeout:${clip.id}`)}
      />
    {/if}
  {/if}
</section>

<style>
  .tabs {
    display: flex;
    background: var(--panel);
    border-bottom: 1px solid var(--line);
    /* Phones: stays in view while the tools scroll under the picture (App.svelte). */
    position: sticky;
    top: 0;
    z-index: 5;
  }
  .tabs button {
    flex: 1;
    flex-direction: column;
    gap: 0;
    border-radius: 0;
    background: transparent;
    font-size: 11px;
    min-height: 52px;
    color: var(--muted);
  }
  .tabs button.active {
    color: var(--accent);
  }
  .panel {
    padding: 8px 12px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    background: var(--panel);
    /* Phones: the panel grows and App's area under the picture scrolls, so sticky rows inside
       (the Colour sections) stick under the tabs, which end here. */
    --tools-sticky: 53px;
  }
  .row {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
  .info {
    flex: 1;
    color: var(--muted);
    font-size: 13px;
    text-align: center;
  }
  .danger {
    color: var(--danger);
  }
  .label {
    color: var(--muted);
    font-size: 13px;
    margin-top: 6px;
  }
  /* Rows of choices wrap: scrolled sideways, they hid choices (the active one too). */
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chips button {
    flex: none;
    font-size: 13px;
  }
  /* In the side column (App.svelte) the tools use its whole height. */
  @media (min-width: 900px) and (orientation: landscape) {
    .panel {
      flex: 1;
      max-height: none;
      padding: 12px 16px;
      /* The side column: the panel scrolls itself, under the tabs. */
      overflow-y: auto;
      --tools-sticky: 0px;
    }
  }
  .center {
    justify-content: center;
  }
  .name {
    flex: 1;
    text-align: left;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .songs {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .song-row {
    justify-content: flex-start;
    gap: 8px;
    min-height: 40px;
    font-size: 13px;
    background: transparent;
    text-align: left;
  }
  .song-row.active {
    background: var(--panel-2);
    box-shadow: inset 3px 0 0 var(--accent);
  }
  .when {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    font-size: 12px;
  }
  .missing {
    color: #ffd27a;
    font-size: 11px;
  }
  .warn {
    margin: 4px 0 8px;
    padding: 8px 10px;
    border-radius: 8px;
    background: #ffb02022;
    color: #ffd27a;
    font-size: 13px;
  }
  .warn button {
    min-height: 32px;
    padding: 4px 10px;
    margin: 0 2px;
  }
  .small {
    font-size: 12px;
    margin: 4px 0 0;
  }
  .hint {
    color: var(--muted);
    text-align: center;
    margin: 12px 0;
  }
</style>
