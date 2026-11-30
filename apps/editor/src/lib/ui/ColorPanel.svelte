<script lang="ts">
  // The Colour tool, after immich-raw (Lightroom's panels): Basic, Looks (movie filters), Tone
  // Curve, Color Mixer, Color Grading and Effects. Every slider reports a coalescing key, so one
  // drag is one undo step.
  import {
    BANDS,
    BAND_LABELS,
    BASIC_PARAMS,
    CURVE_PARAMS,
    EFFECT_PARAMS,
    GRADING_PARAMS,
    LOOKS,
    LOOK_AMOUNT,
    LOOK_IDS,
    WHEELS,
    WHEEL_LABELS,
    WHEEL_PARAMS,
    withBand,
    withCurve,
    withWheel,
    type BasicKey,
    type ColorAdjust,
    type LutRef,
    type ColorParam,
    type LookId,
    type MixerChannel,
    type WheelId,
  } from '@immich-video/timeline';
  import { mdiClose, mdiPlus } from '@mdi/js';
  import { untrack } from 'svelte';
  import { LookThumbs, type LookPreview } from '../look-thumbs.ts';
  import { lutLibrary } from '../luts.svelte.ts';
  import Icon from './Icon.svelte';
  import Slider from './Slider.svelte';

  let {
    color,
    onchange,
    preview,
  }: {
    color: ColorAdjust;
    onchange: (next: ColorAdjust, key?: string) => void;
    /** The clip's picture, for the look thumbnails (none without it). */
    preview?: LookPreview;
  } = $props();

  type Section = 'basic' | 'looks' | 'curve' | 'mixer' | 'grading' | 'effects';
  const SECTIONS: { id: Section; label: string }[] = [
    { id: 'basic', label: 'Basic' },
    { id: 'looks', label: 'Looks' },
    { id: 'curve', label: 'Curve' },
    { id: 'mixer', label: 'Mixer' },
    { id: 'grading', label: 'Grading' },
    { id: 'effects', label: 'Effects' },
  ];
  let section = $state<Section>('basic');
  let channel = $state<MixerChannel>('saturation');
  let wheel = $state<WheelId>('shadows');

  const fmt = (spec: ColorParam) => (v: number) => {
    const text = v.toFixed(spec.decimals ?? 0) + (spec.unit ?? '');
    return spec.min < 0 && v > 0 ? `+${text}` : text;
  };

  // Strips under the sliders: what moving them does.
  const HUE_TRACK = 'linear-gradient(90deg, hsl(0 80% 55%), hsl(60 80% 55%), hsl(120 80% 45%), hsl(180 80% 45%), hsl(240 80% 60%), hsl(300 80% 55%), hsl(360 80% 55%))';
  const TRACKS: Partial<Record<BasicKey, string>> = {
    temperature: 'linear-gradient(90deg, #4a7bd8, #9aa0a6, #e0a43a)',
    tint: 'linear-gradient(90deg, #4caf50, #9aa0a6, #c654c2)',
  };
  /** Band colours (HSV hue of Lightroom's band centres). */
  const BAND_HUE: Record<(typeof BANDS)[number], number> = { red: 0, orange: 30, yellow: 60, green: 120, aqua: 180, blue: 240, purple: 270, magenta: 300 };
  function bandTrack(b: (typeof BANDS)[number]): string {
    const h = BAND_HUE[b];
    if (channel === 'hue') return `linear-gradient(90deg, hsl(${h - 30} 75% 55%), hsl(${h} 75% 55%), hsl(${h + 30} 75% 55%))`;
    if (channel === 'saturation') return `linear-gradient(90deg, hsl(${h} 0% 55%), hsl(${h} 85% 55%))`;
    return `linear-gradient(90deg, hsl(${h} 75% 25%), hsl(${h} 75% 75%))`;
  }

  const set = (key: keyof ColorAdjust, value: unknown, coalesce = true) => onchange({ ...color, [key]: value } as ColorAdjust, coalesce ? `color:${key}` : undefined);

  function pickLook(id: LookId | null) {
    onchange({ ...color, look: id, lut: null, lookAmount: id && color.look !== id ? 100 : color.lookAmount });
  }

  // Custom looks: .cube LUTs imported into this browser.
  $effect(() => void lutLibrary.load());
  let lutInput = $state<HTMLInputElement>();
  let lutError = $state('');
  let importing = $state(false);
  const lutMissing = $derived(!!color.lut && !lutLibrary.list.some((l) => l.id === color.lut!.id));
  const lookName = $derived(color.look ? LOOKS[color.look].label : (color.lut?.name ?? ''));

  function pickLut(ref: LutRef) {
    onchange({ ...color, look: null, lut: ref, lookAmount: color.lut?.id !== ref.id ? 100 : color.lookAmount });
  }

  async function importLuts(files: FileList | null) {
    if (!files?.length) return;
    lutError = '';
    importing = true;
    let last: LutRef | null = null;
    const errors: string[] = [];
    for (const f of files) {
      try {
        last = await lutLibrary.importFile(f);
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
    importing = false;
    lutError = errors.join(' ');
    if (lutInput) lutInput.value = '';
    if (last) pickLut(last);
  }

  // Look thumbnails: the clip's picture with the current settings and each look (at full amount;
  // the chosen one at its amount, like the preview). Drawn while the Looks section is open.
  const canvases = new Map<string, HTMLCanvasElement>();
  let canvasCount = $state(0);
  let thumbs: LookThumbs | null = null;
  let drawSeq = 0;
  /** The thumbnails' width/height: the project's, between square and 16:9. */
  const thumbAspect = $derived(Math.min(16 / 9, Math.max(1, preview?.aspect ?? 16 / 9)));

  function thumb(node: HTMLCanvasElement, key: string) {
    canvases.set(key, node);
    canvasCount++;
    return {
      destroy() {
        if (canvases.get(key) === node) canvases.delete(key);
      },
    };
  }

  function thumbColor(key: string): ColorAdjust | null {
    if (key === 'none') return { ...color, look: null, lut: null };
    if (key.startsWith('lut:')) {
      const ref = lutLibrary.list.find((l) => l.id === key.slice(4));
      return ref ? { ...color, look: null, lut: ref, lookAmount: color.lut?.id === ref.id ? color.lookAmount : 100 } : null;
    }
    const id = key as LookId;
    return { ...color, look: id, lut: null, lookAmount: color.look === id ? color.lookAmount : 100 };
  }

  async function drawThumbs(p: LookPreview) {
    const seq = ++drawSeq;
    try {
      thumbs ??= new LookThumbs();
    } catch {
      return; // no WebGL for a second canvas: the looks show as text only
    }
    let picture = p.frame();
    if (!picture && !thumbs.has(p.clipId)) {
      const img = await thumbs.still(p.still);
      if (seq !== drawSeq || !thumbs) return;
      if (img) picture = { source: img, width: img.naturalWidth, height: img.naturalHeight };
    }
    const jobs = [...canvases].flatMap(([key, canvas]) => {
      const c = thumbColor(key);
      return c ? [{ canvas, color: c }] : [];
    });
    thumbs.render(picture, p.clipId, p.transform, thumbAspect, lutLibrary.map, jobs);
  }

  $effect(() => {
    if (section !== 'looks' || !preview) return;
    // Redraw on a new frame, an edit, new thumbnails or a change of the custom looks.
    const p = preview;
    void p.tick;
    void color;
    void canvasCount;
    void lutLibrary.list;
    const timer = setTimeout(() => untrack(() => void drawThumbs(p)), thumbs ? 120 : 0);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    if (section !== 'looks') return;
    return () => {
      drawSeq++;
      thumbs?.dispose();
      thumbs = null;
    };
  });

  async function removeLut(ref: LutRef) {
    if (!confirm(`Remove “${ref.name}” from this browser? Clips that use it show without it until you import it again.`)) return;
    try {
      await lutLibrary.remove(ref.id);
    } catch (e) {
      lutError = e instanceof Error ? e.message : String(e);
    }
  }
</script>

<div class="sections" role="tablist" aria-label="Colour sections">
  {#each SECTIONS as s (s.id)}
    <button role="tab" aria-selected={section === s.id} class:active={section === s.id} onclick={() => (section = s.id)}
      >{s.label}{#if s.id === 'looks' && (color.look || color.lut)}<span class="dot" aria-hidden="true"></span>{/if}</button
    >
  {/each}
</div>

{#if section === 'basic'}
  {#each Object.entries(BASIC_PARAMS) as [key, spec] (key)}
    <Slider
      label={spec.label}
      value={color[key as BasicKey]}
      min={spec.min}
      max={spec.max}
      step={spec.step}
      reset={spec.default}
      format={fmt(spec)}
      track={TRACKS[key as BasicKey]}
      oninput={(v) => set(key as BasicKey, v)}
    />
  {/each}
{:else if section === 'looks'}
  <div class="looks">
    <button class="look" class:active={!color.look && !color.lut} onclick={() => pickLook(null)}
      >{#if preview}<canvas use:thumb={'none'} style:aspect-ratio={thumbAspect} aria-hidden="true"></canvas>{/if}<strong>None</strong><small>your settings only</small></button
    >
    {#each LOOK_IDS as id (id)}
      <button class="look" class:active={color.look === id} onclick={() => pickLook(id)}
        >{#if preview}<canvas use:thumb={id} style:aspect-ratio={thumbAspect} aria-hidden="true"></canvas>{/if}<strong>{LOOKS[id].label}</strong><small>{LOOKS[id].note}</small></button
      >
    {/each}
  </div>
  <h3 class="sub">Custom looks</h3>
  <div class="looks">
    {#each lutLibrary.list as l (l.id)}
      <div class="custom" class:thumbs={!!preview} class:active={color.lut?.id === l.id}>
        <button class="look" class:active={color.lut?.id === l.id} onclick={() => pickLut(l)}
          >{#if preview}<canvas use:thumb={`lut:${l.id}`} style:aspect-ratio={thumbAspect} aria-hidden="true"></canvas>{/if}<strong>{l.name}</strong><small>.cube LUT</small></button>
        <button class="remove" aria-label="Remove {l.name} from this browser" title="Remove from this browser" onclick={() => removeLut(l)}><Icon path={mdiClose} size={16} /></button>
      </div>
    {/each}
    {#if lutMissing && color.lut}
      <button class="look active missing" onclick={() => lutInput?.click()}><strong>{color.lut.name}</strong><small>not in this browser: import the file again</small></button>
    {/if}
    <button class="look add" disabled={importing} onclick={() => lutInput?.click()}>
      <strong><Icon path={mdiPlus} size={16} /> {importing ? 'Importing…' : 'Import .cube'}</strong><small>a 3D LUT file</small>
    </button>
  </div>
  <input bind:this={lutInput} type="file" accept=".cube" multiple hidden onchange={(e) => importLuts(e.currentTarget.files)} />
  {#if lutError}<p class="error">{lutError}</p>{/if}
  {#if color.look || color.lut}
    <Slider
      label="{lookName} amount"
      value={color.lookAmount}
      min={LOOK_AMOUNT.min}
      max={LOOK_AMOUNT.max}
      reset={LOOK_AMOUNT.default}
      format={(v) => `${Math.round(v)} %`}
      oninput={(v) => set('lookAmount', v)}
    />
    <p class="hint">A look works under your own settings: the other sections still change the picture on top of it.</p>
  {/if}
  <p class="hint">Custom looks stay in this browser; the project remembers which one a clip uses. Elsewhere, import the same file again.</p>
{:else if section === 'curve'}
  <p class="hint">The tone curve by region: the brightest parts, light midtones, dark midtones, the darkest parts.</p>
  {#each Object.entries(CURVE_PARAMS) as [key, spec] (key)}
    <Slider
      label={spec.label}
      value={color.curve[key as keyof ColorAdjust['curve']]}
      min={spec.min}
      max={spec.max}
      reset={spec.default}
      format={fmt(spec)}
      oninput={(v) => onchange(withCurve(color, key as keyof ColorAdjust['curve'], v), `color:curve:${key}`)}
    />
  {/each}
{:else if section === 'mixer'}
  <div class="chips">
    {#each ['hue', 'saturation', 'luminance'] as const as ch (ch)}
      <button class:active={channel === ch} onclick={() => (channel = ch)}>{ch === 'hue' ? 'Hue' : ch === 'saturation' ? 'Saturation' : 'Luminance'}</button>
    {/each}
  </div>
  {#each BANDS as b (b)}
    <Slider
      label={BAND_LABELS[b]}
      value={color.mixer[channel][b]}
      min={-100}
      max={100}
      format={(v) => (v > 0 ? `+${Math.round(v)}` : String(Math.round(v)))}
      track={bandTrack(b)}
      oninput={(v) => onchange(withBand(color, channel, b, v), `color:mixer:${channel}:${b}`)}
    />
  {/each}
{:else if section === 'grading'}
  <div class="chips">
    {#each WHEELS as w (w)}
      {@const g = color.grading[w]}
      <button class:active={wheel === w} onclick={() => (wheel = w)}>
        <span class="swatch" style:background={g.sat > 0 ? `hsl(${g.hue} ${40 + g.sat * 0.5}% 50%)` : 'transparent'}></span>{WHEEL_LABELS[w]}
      </button>
    {/each}
  </div>
  {@const g = color.grading[wheel]}
  <Slider label="Hue" value={g.hue} min={0} max={359} reset={0} format={(v) => `${Math.round(v)}°`} track={HUE_TRACK} oninput={(v) => onchange(withWheel(color, wheel, 'hue', v), `color:grade:${wheel}:hue`)} />
  <Slider
    label="Saturation"
    value={g.sat}
    min={WHEEL_PARAMS.sat.min}
    max={WHEEL_PARAMS.sat.max}
    track="linear-gradient(90deg, hsl({g.hue} 0% 50%), hsl({g.hue} 80% 50%))"
    oninput={(v) => onchange(withWheel(color, wheel, 'sat', v), `color:grade:${wheel}:sat`)}
  />
  <Slider label="Luminance" value={g.lum} min={-100} max={100} format={fmt(WHEEL_PARAMS.lum)} oninput={(v) => onchange(withWheel(color, wheel, 'lum', v), `color:grade:${wheel}:lum`)} />
  <Slider
    label="Blending"
    value={color.grading.blending}
    min={0}
    max={100}
    reset={GRADING_PARAMS.blending.default}
    oninput={(v) => onchange({ ...color, grading: { ...color.grading, blending: v } }, 'color:grade:blending')}
  />
  <Slider
    label="Balance"
    value={color.grading.balance}
    min={-100}
    max={100}
    format={fmt(GRADING_PARAMS.balance)}
    oninput={(v) => onchange({ ...color, grading: { ...color.grading, balance: v } }, 'color:grade:balance')}
  />
{:else if section === 'effects'}
  {#each Object.entries(EFFECT_PARAMS) as [key, spec] (key)}
    <Slider
      label={spec.label}
      value={color[key as keyof typeof EFFECT_PARAMS]}
      min={spec.min}
      max={spec.max}
      reset={spec.default}
      format={fmt(spec)}
      oninput={(v) => set(key as keyof typeof EFFECT_PARAMS, v)}
    />
  {/each}
  <p class="hint">Grain moves from frame to frame, like film. It makes the file bigger at the same quality.</p>
{/if}

<style>
  /* All six fit across a phone, and stay in view under the tool tabs while the sliders scroll
     (ToolPanel sets --tools-sticky to where they end). */
  .sections {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 4px;
    margin: 0 -4px 4px;
    padding: 4px;
    position: sticky;
    top: var(--tools-sticky, 0px);
    z-index: 4;
    background: var(--panel);
  }
  .sections button {
    min-width: 0;
    min-height: 34px;
    padding: 4px 2px;
    font-size: 13px;
    position: relative;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dot {
    position: absolute;
    top: 6px;
    right: 4px;
    width: 6px;
    height: 6px;
    border-radius: 3px;
    background: var(--accent);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chips button {
    min-height: 34px;
    padding: 4px 10px;
    font-size: 13px;
    gap: 6px;
  }
  .swatch {
    width: 10px;
    height: 10px;
    border-radius: 5px;
    border: 1px solid var(--line);
  }
  .looks {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 6px;
  }
  .look {
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
    padding: 8px 10px;
    text-align: left;
  }
  .look strong {
    font-size: 14px;
  }
  .look canvas {
    display: block;
    width: 100%;
    margin-bottom: 6px;
    border-radius: 4px;
    background: #000;
  }
  .look small {
    color: var(--muted);
    font-size: 11px;
  }
  .sub {
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
    margin: 10px 0 4px;
  }
  .custom {
    position: relative;
    display: grid;
  }
  .custom .remove {
    position: absolute;
    top: 2px;
    right: 2px;
    min-height: 28px;
    min-width: 28px;
    padding: 0;
    background: transparent;
    border: none;
    color: var(--muted);
  }
  .custom .look {
    overflow: hidden;
  }
  .custom .look strong {
    padding-right: 20px;
  }
  .custom.thumbs .look strong {
    padding-right: 0;
  }
  .custom.thumbs .remove {
    top: 12px;
    right: 12px;
    min-height: 26px;
    min-width: 26px;
    border-radius: 13px;
    background: rgb(0 0 0 / 0.55);
    color: #fff;
  }
  .custom .look strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 100%;
  }
  .look.add strong {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .missing small {
    color: var(--danger, #e57373);
  }
  .error {
    color: var(--danger, #e57373);
    font-size: 12px;
    margin: 4px 0;
  }
  .hint {
    color: var(--muted);
    font-size: 12px;
    margin: 4px 0;
  }
</style>
