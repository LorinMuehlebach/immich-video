<script lang="ts">
  // The tools for the selected clip: Clip (order, delete, speed), Crop & rotate, Colour, Audio;
  // and Music, for the whole project (the soundtrack and how it mixes with the clips' sound). Every change goes through `onchange` with a coalescing key, so one slider drag
  // is one undo step.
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
    updateSoundtrack,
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
    mdiDeleteOutline,
    mdiFilmstrip,
    mdiFlipHorizontal,
    mdiMusicNote,
    mdiMusicNotePlus,
    mdiSwapHorizontal,
    mdiPaletteOutline,
    mdiRotateLeft,
    mdiRotateRight,
    mdiVolumeHigh,
    mdiVolumeOff,
  } from '@mdi/js';
  import Icon from './Icon.svelte';
  import ColorPanel from './ColorPanel.svelte';
  import Slider from './Slider.svelte';

  let {
    project,
    selectedId,
    onchange,
    musicReady,
    onpickmusic,
  }: {
    project: Project;
    selectedId: string | null;
    onchange: (next: Project, key?: string) => void;
    /** The soundtrack's file is at hand (or there is no soundtrack). */
    musicReady: boolean;
    /** A song file was picked: to add, replace, or find the soundtrack's file again. */
    onpickmusic: (file: File) => void;
  } = $props();

  type Tab = 'clip' | 'crop' | 'color' | 'audio' | 'music';
  let tab = $state<Tab>('clip');

  const index = $derived(project.clips.findIndex((c) => c.id === selectedId));
  const clip = $derived(index >= 0 ? project.clips[index]! : null);

  const ASPECTS: { label: string; value: number | null }[] = [
    { label: 'Original', value: null },
    { label: '16:9', value: 16 / 9 },
    { label: '9:16', value: 9 / 16 },
    { label: '1:1', value: 1 },
    { label: '4:5', value: 4 / 5 },
  ];


  let musicInput: HTMLInputElement;
  const pickMusic = () => musicInput.click();
  /** The clips' own sound level, as the first video clip has it. */
  const originalVolume = $derived(project.clips.find((c) => c.kind === 'video')?.audio.volume ?? 1);
  const percent = (v: number) => `${Math.round(v)} %`;
  const seconds = (v: number) => `${v.toFixed(1)} s`;

  const canvasAspect = $derived(project.canvas.width / project.canvas.height);
  const sameAspect = (a: number) => Math.abs(a - canvasAspect) < 0.01;
</script>

<nav class="tabs" aria-label="Tools">
  <button class:active={tab === 'clip'} onclick={() => (tab = 'clip')}><Icon path={mdiFilmstrip} /><span>Clip</span></button>
  <button class:active={tab === 'crop'} onclick={() => (tab = 'crop')}><Icon path={mdiCropRotate} /><span>Crop</span></button>
  <button class:active={tab === 'color'} onclick={() => (tab = 'color')}><Icon path={mdiPaletteOutline} /><span>Colour</span></button>
  <button class:active={tab === 'audio'} onclick={() => (tab = 'audio')}><Icon path={mdiVolumeHigh} /><span>Audio</span></button>
  <button class:active={tab === 'music'} onclick={() => (tab = 'music')}><Icon path={mdiMusicNote} /><span>Music</span></button>
</nav>

<input
  type="file"
  accept="audio/*"
  hidden
  bind:this={musicInput}
  onchange={(e) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (file) onpickmusic(file);
  }}
/>

<section class="panel">
  {#if tab === 'music'}
    {@const st = project.soundtrack}
    {#if !st}
      <p class="hint">Add a song from this device. It plays under the whole video, with the clips’ own sound.</p>
      <div class="row center">
        <button class="primary" onclick={pickMusic}><Icon path={mdiMusicNotePlus} /><span>Add music</span></button>
      </div>
    {:else}
      <div class="row">
        <Icon path={mdiMusicNote} />
        <span class="info name" title={st.name}>{st.name} · {formatTime(st.duration, 0)}</span>
        <button onclick={pickMusic} aria-label="Replace music" title="Replace music"><Icon path={mdiSwapHorizontal} /></button>
        <button class="danger" onclick={() => onchange(removeSoundtrack(project))} aria-label="Remove music" title="Remove music"
          ><Icon path={mdiDeleteOutline} /></button
        >
      </div>
      {#if !musicReady}
        <p class="warn">
          This song stays on the device it was added on. <button onclick={pickMusic}>Pick “{st.name}”</button> on this device to hear it.
        </p>
      {/if}
      <Slider
        label="Music"
        value={st.volume * 100}
        min={0}
        max={200}
        reset={100}
        format={percent}
        oninput={(v) => onchange(updateSoundtrack(project, { volume: v / 100 }), 'music:volume')}
      />
      <Slider
        label="Original sound"
        value={originalVolume * 100}
        min={0}
        max={200}
        reset={100}
        format={percent}
        oninput={(v) => onchange(setClipsVolume(project, v / 100), 'clips:volume')}
      />
      <Slider
        label="Start in song"
        value={st.in / SECOND}
        min={0}
        max={Math.max(0, (st.duration - MIN_CLIP) / SECOND)}
        step={0.1}
        format={(v) => formatTime(v * SECOND)}
        oninput={(v) => onchange(updateSoundtrack(project, { in: Math.round(v * SECOND) }), 'music:in')}
      />
      <Slider
        label="Fade in"
        value={st.fadeIn / SECOND}
        min={0}
        max={10}
        step={0.1}
        format={seconds}
        oninput={(v) => onchange(updateSoundtrack(project, { fadeIn: Math.round(v * SECOND) }), 'music:fadein')}
      />
      <Slider
        label="Fade out"
        value={st.fadeOut / SECOND}
        min={0}
        max={10}
        step={0.1}
        format={seconds}
        oninput={(v) => onchange(updateSoundtrack(project, { fadeOut: Math.round(v * SECOND) }), 'music:fadeout')}
      />
      <p class="hint small">“Original sound” sets every clip’s volume; set single clips in Audio.</p>
    {/if}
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
    <ColorPanel color={clip.color} onchange={(next, key) => onchange(updateClip(project, clip.id, (c) => ({ ...c, color: next })), key && `${key}:${clip.id}`)} />
    <div class="row">
      <button onclick={() => onchange(updateClip(project, clip.id, (c) => ({ ...c, color: neutralColor() })))}>Reset</button>
      <button onclick={() => onchange(applyColorToAll(project, clip.id))}>Apply to all clips</button>
    </div>
  {:else if tab === 'audio'}
    {#if clip.kind !== 'video'}
      <p class="hint">Photos have no sound.</p>
    {:else}
      {@const maxFade = Math.min(5, clipLength(clip) / SECOND / 2)}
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
    overflow-y: auto;
    max-height: 32dvh;
    background: var(--panel);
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
  .chips {
    display: flex;
    gap: 6px;
    overflow-x: auto;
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
