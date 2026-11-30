<script lang="ts">
  // Lightroom-style slider row (as in immich-raw): label, track, value.
  // Double-click (or double-tap) the label or the track to reset; click the value to type one;
  // Shift + arrow keys move ten steps.
  let {
    label,
    value,
    min,
    max,
    step = 1,
    reset = 0,
    format = (v: number) => String(Math.round(v)),
    track,
    oninput,
  }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    reset?: number;
    format?: (v: number) => string;
    /** A CSS background used as the track (hue, temperature …). */
    track?: string;
    oninput: (v: number) => void;
  } = $props();

  const clampSnap = (v: number) => {
    const snapped = Math.round((v - min) / step) * step + min;
    return Math.min(max, Math.max(min, Number(snapped.toFixed(6))));
  };

  // Touch browsers don't always fire dblclick; count two quick taps as one.
  let lastTap = 0;
  function onTap(e: PointerEvent) {
    if (e.pointerType === 'mouse') return;
    const now = performance.now();
    if (now - lastTap < 350) {
      oninput(reset);
      lastTap = 0;
    } else lastTap = now;
  }

  function onKey(e: KeyboardEvent) {
    if (!e.shiftKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const dir = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 1;
    oninput(clampSnap(value + dir * step * 10));
  }

  let editing = $state(false);
  let text = $state('');

  function startEdit() {
    text = format(value).replace(/[^\d.,:+-]/g, '');
    editing = true;
  }

  /** "12", "+12 %", "-0,5", "1:23.4" (minutes:seconds) → number, or NaN. */
  function parse(raw: string): number {
    const clean = raw.replace(',', '.').replace(/[^\d.:-]/g, '');
    const sign = clean.startsWith('-') ? -1 : 1;
    return sign * clean.replace('-', '').split(':').reduce((acc, p) => acc * 60 + Number(p), 0);
  }

  function finishEdit(apply: boolean) {
    if (!editing) return;
    editing = false;
    if (!apply) return;
    const v = parse(text);
    if (text.trim() !== '' && Number.isFinite(v)) oninput(clampSnap(v));
  }

  function focusSelect(node: HTMLInputElement) {
    node.focus();
    node.select();
  }
</script>

<div class="row">
  <span class="label" role="button" tabindex="-1" title="Double-click to reset" ondblclick={() => oninput(reset)} onpointerup={onTap}>{label}</span>
  <input
    type="range"
    {min}
    {max}
    {step}
    {value}
    aria-label={label}
    style:--track={track || null}
    class:custom-track={!!track}
    oninput={(e) => oninput(Number(e.currentTarget.value))}
    ondblclick={() => oninput(reset)}
    onpointerup={onTap}
    onkeydown={onKey}
  />
  {#if editing}
    <input
      class="num"
      inputmode="decimal"
      bind:value={text}
      use:focusSelect
      onblur={() => finishEdit(true)}
      onkeydown={(e) => {
        if (e.key === 'Enter') finishEdit(true);
        if (e.key === 'Escape') finishEdit(false);
        e.stopPropagation();
      }}
    />
  {:else}
    <button type="button" class="value" class:changed={value !== reset} tabindex="-1" title="Click to type a value" onclick={startEdit}>{format(value)}</button>
  {/if}
</div>

<style>
  .row {
    display: grid;
    grid-template-columns: 96px 1fr 68px;
    align-items: center;
    gap: 8px;
    height: 26px;
  }
  .label {
    color: var(--text);
    font-size: 13px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: default;
    user-select: none;
    -webkit-user-select: none;
  }
  .value,
  .num {
    font: 12px ui-monospace, SFMono-Regular, Consolas, monospace;
    text-align: right;
    width: 68px;
    white-space: nowrap;
    min-height: 0;
    min-width: 0;
    padding: 1px 4px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--muted);
    border-radius: 3px;
    justify-content: flex-end;
  }
  .value.changed {
    color: var(--text);
  }
  .value:hover {
    border-color: var(--line, #444);
  }
  .num {
    color: var(--text);
    border-color: var(--accent);
    background: var(--bg);
    outline: none;
  }
  input[type='range'] {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 16px;
    background: transparent;
    margin: 0;
  }
  input[type='range']::-webkit-slider-runnable-track {
    height: 3px;
    background: var(--track, #4a4a4a);
    border-radius: 2px;
  }
  input[type='range']::-moz-range-track {
    height: 3px;
    background: var(--track, #4a4a4a);
    border-radius: 2px;
  }
  input[type='range'].custom-track::-webkit-slider-runnable-track {
    height: 4px;
  }
  input[type='range'].custom-track::-moz-range-track {
    height: 4px;
  }
  input[type='range']::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 11px;
    height: 11px;
    margin-top: -4px;
    border-radius: 50%;
    background: #d9d9d9;
    border: none;
  }
  input[type='range']::-moz-range-thumb {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: #d9d9d9;
    border: none;
  }
  input[type='range']:focus-visible::-webkit-slider-thumb {
    outline: 2px solid var(--accent);
  }
  input[type='range']:hover::-webkit-slider-thumb {
    background: #fff;
  }
  /* Touch: taller rows and a thumb a finger can hold; vertical swipes still scroll the panel. */
  @media (pointer: coarse) {
    .row {
      grid-template-columns: 100px 1fr 70px;
      height: 38px;
      gap: 10px;
    }
    .value,
    .num {
      width: 70px;
      padding: 6px 4px;
    }
    input[type='range'] {
      height: 32px;
      touch-action: pan-y;
    }
    input[type='range']::-webkit-slider-runnable-track {
      height: 4px;
    }
    input[type='range']::-webkit-slider-thumb {
      width: 22px;
      height: 22px;
      margin-top: -9px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.6);
    }
    input[type='range']::-moz-range-thumb {
      width: 22px;
      height: 22px;
    }
  }
</style>
