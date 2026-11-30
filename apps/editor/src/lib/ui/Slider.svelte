<script lang="ts">
  // A labelled slider with a large touch target. Double-tap (or double-click) the label to reset.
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
    /** A CSS background shown as a strip under the slider (hue, temperature …). */
    track?: string;
    oninput: (v: number) => void;
  } = $props();

  let lastTap = 0;
  function tapLabel() {
    const now = performance.now();
    if (now - lastTap < 350) oninput(reset);
    lastTap = now;
  }
</script>

<div class="slider">
  <button type="button" class="label" onpointerup={tapLabel} title="Double-tap to reset">
    <span>{label}</span>
    <span class="value" class:changed={value !== reset}>{format(value)}</span>
  </button>
  <input type="range" {min} {max} {step} {value} oninput={(e) => oninput(Number(e.currentTarget.value))} aria-label={label} />
  {#if track}<div class="track" style:background={track}></div>{/if}
</div>

<style>
  .slider {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .label {
    min-height: 28px;
    padding: 0 2px;
    background: transparent;
    justify-content: space-between;
    color: var(--muted);
    font-size: 13px;
  }
  .value.changed {
    color: var(--text);
  }
  input[type='range'] {
    width: 100%;
    height: 36px;
    margin: 0;
    accent-color: var(--accent);
    touch-action: pan-y;
  }
  .track {
    height: 4px;
    margin: -10px 13px 8px;
    border-radius: 2px;
    pointer-events: none;
  }
  input[type='range']::-webkit-slider-thumb {
    width: 26px;
    height: 26px;
  }
</style>
