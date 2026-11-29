<script lang="ts">
  // The tools below the timeline, for the selected clip: Clip (order, delete), Crop & rotate,
  // Colour, Audio. Every change goes through `onchange` with a coalescing key, so one slider drag
  // is one undo step.
  import {
    applyColorToAll,
    clipLength,
    cropForAspect,
    formatTime,
    moveClip,
    NEUTRAL_COLOR,
    removeClip,
    rotateQuarter,
    setCanvasAspect,
    setColor,
    setTransform,
    updateClip,
    type ColorAdjust,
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
    mdiPaletteOutline,
    mdiRotateLeft,
    mdiRotateRight,
    mdiVolumeHigh,
    mdiVolumeOff,
  } from '@mdi/js';
  import Icon from './Icon.svelte';
  import Slider from './Slider.svelte';

  let {
    project,
    selectedId,
    onchange,
  }: {
    project: Project;
    selectedId: string | null;
    onchange: (next: Project, key?: string) => void;
  } = $props();

  type Tab = 'clip' | 'crop' | 'color' | 'audio';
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

  const COLOR: { key: keyof ColorAdjust; label: string; min: number; max: number; step: number; format?: (v: number) => string }[] = [
    { key: 'exposure', label: 'Brightness', min: -3, max: 3, step: 0.05, format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} EV` },
    { key: 'contrast', label: 'Contrast', min: -100, max: 100, step: 1 },
    { key: 'highlights', label: 'Highlights', min: -100, max: 100, step: 1 },
    { key: 'shadows', label: 'Shadows', min: -100, max: 100, step: 1 },
    { key: 'saturation', label: 'Saturation', min: -100, max: 100, step: 1 },
    { key: 'temperature', label: 'Temperature', min: -100, max: 100, step: 1 },
    { key: 'tint', label: 'Tint', min: -100, max: 100, step: 1 },
  ];

  const canvasAspect = $derived(project.canvas.width / project.canvas.height);
  const sameAspect = (a: number) => Math.abs(a - canvasAspect) < 0.01;
</script>

<nav class="tabs" aria-label="Tools">
  <button class:active={tab === 'clip'} onclick={() => (tab = 'clip')}><Icon path={mdiFilmstrip} /><span>Clip</span></button>
  <button class:active={tab === 'crop'} onclick={() => (tab = 'crop')}><Icon path={mdiCropRotate} /><span>Crop</span></button>
  <button class:active={tab === 'color'} onclick={() => (tab = 'color')}><Icon path={mdiPaletteOutline} /><span>Colour</span></button>
  <button class:active={tab === 'audio'} onclick={() => (tab = 'audio')}><Icon path={mdiVolumeHigh} /><span>Audio</span></button>
</nav>

<section class="panel">
  {#if !clip}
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
    {#each COLOR as s (s.key)}
      <Slider
        label={s.label}
        value={clip.color[s.key]}
        min={s.min}
        max={s.max}
        step={s.step}
        format={s.format}
        oninput={(v) => onchange(setColor(project, clip.id, { [s.key]: v }), `color:${s.key}:${clip.id}`)}
      />
    {/each}
    <div class="row">
      <button onclick={() => onchange(setColor(project, clip.id, { ...NEUTRAL_COLOR }))}>Reset</button>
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
  .hint {
    color: var(--muted);
    text-align: center;
    margin: 12px 0;
  }
</style>
