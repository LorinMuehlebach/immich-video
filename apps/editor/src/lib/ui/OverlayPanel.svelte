<script lang="ts">
  // The Text tab: titles, captions and photos over the video. A list of the overlays (tap one to
  // edit it), "Add text" and "Add photo" (over the whole video), and the selected overlay's settings: its
  // text and look, place, size, turn, opacity, how it comes in and goes out, and when it shows.
  // Every change goes through `onchange` with a coalescing key, so a drag or typing is one undo step.
  import {
    arrangeOverlay,
    duplicateOverlay,
    formatTime,
    MAX_OVERLAY_ANIM,
    moveOverlay,
    OVERLAY_FONTS,
    removeOverlay,
    SECOND,
    trimOverlay,
    updateOverlay,
    type Micros,
    type Overlay,
    type OverlayAnim,
    type OverlayAnimKind,
    type OverlayChange,
    type Project,
    type TextAlign,
    type TextStyle,
  } from '@immich-video/timeline';
  import { OVERLAY_FONT_FACES, overlayFontFamily } from '@immich-video/render';
  import {
    mdiArrangeBringToFront,
    mdiArrangeSendToBack,
    mdiContentCopy,
    mdiDeleteOutline,
    mdiFormatAlignCenter,
    mdiFormatAlignLeft,
    mdiFormatAlignRight,
    mdiFormatText,
    mdiImagePlus,
    mdiTextBoxPlusOutline,
  } from '@mdi/js';
  import { thumbnailUrl } from '../api.ts';
  import { loadFonts } from '../fonts.ts';
  import { newId } from '../id.ts';
  import Icon from './Icon.svelte';
  import Slider from './Slider.svelte';

  let {
    project,
    selectedId,
    time,
    onchange,
    onselect,
    onaddtext,
    onaddphoto,
  }: {
    project: Project;
    selectedId: string | null;
    /** The playhead, for "Starts here" / "Ends here" / "Move here". */
    time: Micros;
    onchange: (next: Project, key?: string) => void;
    onselect: (id: string) => void;
    onaddtext: () => void;
    onaddphoto: () => void;
  } = $props();

  // The font chips and list show each text in its font.
  $effect(() => void loadFonts());

  const selected = $derived(project.overlays.find((o) => o.id === selectedId) ?? null);

  const SWATCHES = ['#ffffff', '#000000', '#ffd60a', '#ff9500', '#ff3b30', '#ff2d92', '#0a84ff', '#34c759'];
  const STYLES: { id: TextStyle; label: string }[] = [
    { id: 'plain', label: 'Plain' },
    { id: 'shadow', label: 'Shadow' },
    { id: 'outline', label: 'Outline' },
    { id: 'box', label: 'Box' },
  ];
  const ALIGNS: { id: TextAlign; icon: string; label: string }[] = [
    { id: 'left', icon: mdiFormatAlignLeft, label: 'Align left' },
    { id: 'center', icon: mdiFormatAlignCenter, label: 'Centre' },
    { id: 'right', icon: mdiFormatAlignRight, label: 'Align right' },
  ];
  const ANIMS: { id: OverlayAnimKind; label: string }[] = [
    { id: 'none', label: 'None' },
    { id: 'fade', label: 'Fade' },
    { id: 'pop', label: 'Pop' },
    { id: 'slide', label: 'Slide' },
  ];
  const ACCENT_LABEL: Record<TextStyle, string> = { plain: '', shadow: 'Shadow colour', outline: 'Outline colour', box: 'Box colour' };

  const set = (o: Overlay, change: OverlayChange, key?: string) => onchange(updateOverlay(project, o.id, change), key && `${key}:${o.id}`);
  const percent = (v: number) => `${Math.round(v)} %`;
  const seconds = (v: number) => `${v.toFixed(1)} s`;

  /** What a row of the list says: a text's first line, or "Photo". */
  const title = (o: Overlay) => (o.kind === 'text' ? o.text.split('\n').find((l) => l.trim()) || 'Empty text' : 'Photo');

  function setAnim(o: Overlay, which: 'in' | 'out', change: Partial<OverlayAnim>, key?: string) {
    const cur = o[which];
    const next = { ...cur, ...change };
    // Picking an animation after None gives it a length.
    if (change.kind && change.kind !== 'none' && cur.duration === 0) next.duration = 300_000;
    set(o, { [which]: next }, key);
  }
</script>

<div class="overlays">
{#if !project.overlays.length}
  <p class="hint">Put titles, captions, a logo or stickers over the video. They show for the whole video; change that below. Double-click a text on the picture to type in it.</p>
{:else}
  <div class="list" role="listbox" aria-label="Text and photos">
    {#each [...project.overlays].reverse() as o (o.id)}
      <button class="item" class:active={o.id === selectedId} role="option" aria-selected={o.id === selectedId} onclick={() => onselect(o.id)}>
        {#if o.kind === 'image'}
          <img src={thumbnailUrl(o.assetId)} alt="" />
        {:else}
          <Icon path={mdiFormatText} size={18} />
        {/if}
        <span class="name" style:font-family={o.kind === 'text' ? `"${overlayFontFamily(o.font)}", sans-serif` : null}>{title(o)}</span>
        <span class="when">{formatTime(o.start)}–{formatTime(o.end)}</span>
      </button>
    {/each}
  </div>
{/if}
<div class="row">
  <button onclick={onaddtext}><Icon path={mdiTextBoxPlusOutline} /><span>Add text</span></button>
  <button onclick={onaddphoto}><Icon path={mdiImagePlus} /><span>Add photo</span></button>
</div>

{#if selected}
  {@const o = selected}
  {@const len = (o.end - o.start) / SECOND}
  <div class="row tools">
    <span class="info">{o.kind === 'text' ? 'Text' : 'Photo'} · {formatTime(o.start)}–{formatTime(o.end)}</span>
    <button onclick={() => onchange(duplicateOverlay(project, o.id, newId()))} aria-label="Duplicate" title="Duplicate"><Icon path={mdiContentCopy} /></button>
    <button onclick={() => onchange(arrangeOverlay(project, o.id, 'front'))} aria-label="Bring to front" title="Bring to front"
      ><Icon path={mdiArrangeBringToFront} /></button
    >
    <button onclick={() => onchange(arrangeOverlay(project, o.id, 'back'))} aria-label="Send to back" title="Send to back"><Icon path={mdiArrangeSendToBack} /></button>
    <button class="danger" onclick={() => onchange(removeOverlay(project, o.id))} aria-label="Delete" title="Delete"><Icon path={mdiDeleteOutline} /></button>
  </div>

  {#if o.kind === 'text'}
    <textarea
      rows="2"
      value={o.text}
      placeholder="Type your text"
      aria-label="Text"
      oninput={(e) => set(o, { text: e.currentTarget.value }, 'otext')}
    ></textarea>

    <div class="label">Font</div>
    <div class="chips" role="group" aria-label="Font">
      {#each OVERLAY_FONTS as f (f)}
        <button
          class:active={o.font === f}
          style:font-family={`"${overlayFontFamily(f)}", sans-serif`}
          style:font-weight={OVERLAY_FONT_FACES[f].weight}
          onclick={() => set(o, { font: f })}>{OVERLAY_FONT_FACES[f].label}</button
        >
      {/each}
    </div>

    <div class="label">Style</div>
    <div class="chips wrap" role="group" aria-label="Style">
      {#each STYLES as s (s.id)}
        <button class:active={o.style === s.id} onclick={() => set(o, { style: s.id })}>{s.label}</button>
      {/each}
      <span class="gap"></span>
      <span class="aligns" role="group" aria-label="Alignment">
        {#each ALIGNS as a (a.id)}
          <button class="icon-chip" class:active={o.align === a.id} onclick={() => set(o, { align: a.id })} aria-label={a.label} title={a.label}><Icon path={a.icon} size={20} /></button>
        {/each}
      </span>
    </div>

    <div class="label">Colour</div>
    {@render swatches(o.color, (c) => set(o, { color: c }, 'ocolor'), 'Text colour')}
    {#if o.style !== 'plain'}
      <div class="label">{ACCENT_LABEL[o.style]}</div>
      {@render swatches(o.accent, (c) => set(o, { accent: c }, 'oaccent'), ACCENT_LABEL[o.style])}
    {/if}
  {:else}
    <div class="row">
      <img class="photo" src={thumbnailUrl(o.assetId)} alt="" />
      <span class="info left">A photo over the video. PNGs keep their transparency.</span>
    </div>
  {/if}

  <Slider
    label="Size"
    value={o.size * 100}
    min={o.kind === 'text' ? 2 : 5}
    max={o.kind === 'text' ? 40 : 150}
    step={0.5}
    reset={o.kind === 'text' ? 8 : 40}
    format={(v) => String(Math.round(v))}
    oninput={(v) => set(o, { size: v / 100 }, 'osize')}
  />
  <Slider label="Left – right" value={o.x * 100} min={0} max={100} step={0.5} reset={50} format={percent} oninput={(v) => set(o, { x: v / 100 }, 'ox')} />
  <Slider label="Top – bottom" value={o.y * 100} min={0} max={100} step={0.5} reset={50} format={percent} oninput={(v) => set(o, { y: v / 100 }, 'oy')} />
  <Slider label="Rotate" value={o.rotate} min={-180} max={180} step={0.5} format={(v) => `${v.toFixed(1)}°`} oninput={(v) => set(o, { rotate: v }, 'orotate')} />
  <Slider label="Opacity" value={o.opacity * 100} min={0} max={100} reset={100} format={percent} oninput={(v) => set(o, { opacity: v / 100 }, 'oopacity')} />

  {#each [['in', 'In'], ['out', 'Out']] as const as [which, label] (which)}
    {@const anim = o[which]}
    <div class="label">{label}</div>
    <div class="chips" role="group" aria-label="{label} animation">
      {#each ANIMS as a (a.id)}
        <button class:active={anim.kind === a.id} onclick={() => setAnim(o, which, { kind: a.id })}>{a.label}</button>
      {/each}
    </div>
    {#if anim.kind !== 'none'}
      <Slider
        label="Length"
        value={anim.duration / SECOND}
        min={0.1}
        max={Math.max(0.1, Math.min(MAX_OVERLAY_ANIM / SECOND, len))}
        step={0.1}
        reset={0.3}
        format={seconds}
        oninput={(v) => setAnim(o, which, { duration: Math.round(v * SECOND) }, `o${which}`)}
      />
    {/if}
  {/each}

  <div class="label">When · {formatTime(o.start)}–{formatTime(o.end)} ({seconds(len)})</div>
  <div class="chips">
    <button onclick={() => onchange(trimOverlay(project, o.id, 'start', time))} disabled={time >= o.end}>Starts here</button>
    <button onclick={() => onchange(trimOverlay(project, o.id, 'end', time))} disabled={time <= o.start}>Ends here</button>
    <button onclick={() => onchange(moveOverlay(project, o.id, time))}>Move here</button>
  </div>
{:else if project.overlays.length}
  <p class="hint small">Tap one above to change it.</p>
{/if}
</div>

{#snippet swatches(value: string, pick: (c: string) => void, label: string)}
  <div class="chips swatches" role="group" aria-label={label}>
    {#each SWATCHES as c (c)}
      <button class="swatch" class:active={value === c} style:background={c} onclick={() => pick(c)} aria-label={c} title={c}></button>
    {/each}
    <label class="swatch custom" class:active={!SWATCHES.includes(value)} title="Other colour" style:background={SWATCHES.includes(value) ? null : value}>
      <input type="color" {value} oninput={(e) => pick(e.currentTarget.value)} aria-label="Other colour" />
    </label>
  </div>
{/snippet}

<style>
  /* One column that keeps its height: the tools panel scrolls instead (in the side column it is
     a fixed-height flex column, which would squash these rows). */
  .overlays {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .overlays > :global(*) {
    flex: none;
  }
  .row {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
  .tools {
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--line);
  }
  .info {
    flex: 1;
    color: var(--muted);
    font-size: 13px;
  }
  .left {
    text-align: left;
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
    align-items: center;
  }
  .chips button {
    flex: none;
    font-size: 13px;
  }
  .chips button.active {
    background: var(--accent);
    color: #fff;
  }
  .wrap {
    flex-wrap: wrap;
    overflow: visible;
  }
  .gap {
    flex: 1;
    min-width: 8px;
  }
  .aligns {
    display: flex;
    gap: 6px;
  }
  .icon-chip {
    padding: 0;
  }
  .swatches {
    padding: 4px;
  }
  .swatch {
    flex: none;
    width: 32px;
    height: 32px;
    min-width: 32px;
    min-height: 32px;
    padding: 0;
    border-radius: 16px;
    box-shadow: inset 0 0 0 1px #fff4;
    cursor: pointer;
  }
  .swatch.active {
    box-shadow:
      0 0 0 2px var(--panel),
      0 0 0 4px var(--accent);
  }
  .custom {
    position: relative;
    background: conic-gradient(red, yellow, lime, aqua, blue, magenta, red);
    overflow: hidden;
  }
  .custom input {
    position: absolute;
    inset: 0;
    opacity: 0;
    width: 100%;
    height: 100%;
    cursor: pointer;
  }
  textarea {
    font: inherit;
    color: var(--text);
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 8px 10px;
    resize: vertical;
    min-height: 56px;
    /* The page turns text selection off for gestures; typing needs it. */
    user-select: text;
    -webkit-user-select: text;
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .item {
    justify-content: flex-start;
    gap: 8px;
    min-height: 40px;
    font-size: 14px;
    background: transparent;
    text-align: left;
  }
  .item.active {
    background: var(--panel-2);
    box-shadow: inset 3px 0 0 var(--accent);
  }
  .item img {
    width: 24px;
    height: 24px;
    object-fit: cover;
    border-radius: 4px;
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .when {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    font-size: 12px;
    font-family: system-ui, sans-serif;
  }
  .photo {
    width: 56px;
    height: 56px;
    object-fit: contain;
    background: repeating-conic-gradient(#444 0 25%, #333 0 50%) 0 0 / 12px 12px;
    border-radius: 6px;
  }
  .hint {
    color: var(--muted);
    text-align: center;
    margin: 12px 0;
  }
  .small {
    font-size: 12px;
    margin: 4px 0 0;
  }
</style>
