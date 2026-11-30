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
    type ColorParam,
    type LookId,
    type MixerChannel,
    type WheelId,
  } from '@immich-video/timeline';
  import Slider from './Slider.svelte';

  let { color, onchange }: { color: ColorAdjust; onchange: (next: ColorAdjust, key?: string) => void } = $props();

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
    onchange({ ...color, look: id, lookAmount: id && color.look !== id ? 100 : color.lookAmount });
  }
</script>

<div class="sections" role="tablist" aria-label="Colour sections">
  {#each SECTIONS as s (s.id)}
    <button role="tab" aria-selected={section === s.id} class:active={section === s.id} onclick={() => (section = s.id)}
      >{s.label}{#if s.id === 'looks' && color.look}<span class="dot" aria-hidden="true"></span>{/if}</button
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
    <button class="look" class:active={!color.look} onclick={() => pickLook(null)}><strong>None</strong><small>your settings only</small></button>
    {#each LOOK_IDS as id (id)}
      <button class="look" class:active={color.look === id} onclick={() => pickLook(id)}><strong>{LOOKS[id].label}</strong><small>{LOOKS[id].note}</small></button>
    {/each}
  </div>
  {#if color.look}
    <Slider
      label="{LOOKS[color.look].label} amount"
      value={color.lookAmount}
      min={LOOK_AMOUNT.min}
      max={LOOK_AMOUNT.max}
      reset={LOOK_AMOUNT.default}
      format={(v) => `${Math.round(v)} %`}
      oninput={(v) => set('lookAmount', v)}
    />
    <p class="hint">A look works under your own settings: the other sections still change the picture on top of it.</p>
  {/if}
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
  .look small {
    color: var(--muted);
    font-size: 11px;
  }
  .hint {
    color: var(--muted);
    font-size: 12px;
    margin: 4px 0;
  }
</style>
