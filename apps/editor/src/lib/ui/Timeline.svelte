<script lang="ts">
  // The timeline, built for thumbs:
  // - the playhead stays in the centre; swiping the strip under it scrubs (native scrolling, so
  //   it has momentum on phones), and so does dragging it with the mouse;
  // - two fingers pinch to zoom (Ctrl/⌘ + wheel on desktop);
  // - tap a clip to select it; drag the selected clip's handles to trim it;
  // - tap the button on a cut to pick a transition into the next clip.
  import {
    clipSpans,
    DEFAULT_TRANSITION,
    formatTime,
    MAX_TRANSITION,
    MIN_TRANSITION,
    overlapAfter,
    projectDuration,
    type Clip,
    type Edge,
    type Micros,
    type Project,
    type Transition,
    type TransitionKind,
    SECOND,
  } from '@immich-video/timeline';
  import { mdiContentCut, mdiGradientHorizontal, mdiPlus, mdiSquare, mdiSquareOutline }  from '@mdi/js';
  import { thumbnailUrl } from '../api.ts';
  import Icon from './Icon.svelte';
  import Slider from './Slider.svelte';

  let {
    project,
    time,
    playing,
    selectedId,
    onseek,
    onselect,
    ontrim,
    ontrimend,
    ontransition,
    ontransitionall,
  }: {
    project: Project;
    time: Micros;
    playing: boolean;
    selectedId: string | null;
    onseek: (t: Micros) => void;
    onselect: (id: string) => void;
    /** A handle moved: the clip's new edge, as a time in its source. */
    ontrim: (id: string, edge: Edge, sourceTime: Micros) => void;
    ontrimend: () => void;
    /** The transition from clip `id` into the next one changed (null: a plain cut). */
    ontransition: (id: string, transition: Transition | null, key?: string) => void;
    ontransitionall: (transition: Transition | null) => void;
  } = $props();

  const HEIGHT = 64;
  const MIN_PX_PER_S = 4;
  const MAX_PX_PER_S = 600;

  let scroller: HTMLDivElement;
  let viewW = $state(0);
  /** Zoom: pixels per second. Starts with the whole project in view. */
  let pxPerS = $state(0);

  const duration = $derived(projectDuration(project));
  // Each clip is drawn from the cut before it to the cut after it (a cut in a transition is in its middle).
  const spans = $derived(clipSpans(project));
  const px = $derived(pxPerS / SECOND); // pixels per microsecond
  const pad = $derived(viewW / 2);

  $effect(() => {
    if (pxPerS === 0 && viewW > 0 && duration > 0) pxPerS = clamp((viewW * 0.8) / (duration / SECOND), MIN_PX_PER_S, MAX_PX_PER_S);
  });

  function clamp(v: number, lo: number, hi: number) {
    return Math.min(hi, Math.max(lo, v));
  }

  // --- scrubbing: scroll position <-> time ---

  // While a finger or the mouse is on the strip, or it is still scrolling from a swipe, the user
  // owns the scroll position; otherwise it follows the playhead.
  let userScrolling = false;
  let pointersDown = 0;
  let mouseDown = false;
  let scrollIdle: ReturnType<typeof setTimeout> | undefined;
  let settingScroll = false;

  $effect(() => {
    // Follow the playhead while playing or after a seek elsewhere, unless the user is scrubbing.
    const left = time * px;
    if (!scroller || userScrolling) return;
    if (Math.abs(scroller.scrollLeft - left) < 0.5) return;
    settingScroll = true;
    scroller.scrollLeft = left;
  });

  function onScroll() {
    if (settingScroll) {
      settingScroll = false;
      return;
    }
    if (!userScrolling) return;
    menu = null;
    onseek(clamp(scroller.scrollLeft / px, 0, duration));
    // Momentum scrolling continues after the finger lifts; the user owns the scroll until it stops.
    releaseSoon();
  }

  function startUserScroll() {
    userScrolling = true;
    clearTimeout(scrollIdle);
  }

  /** Hands the scroll back to the playhead once nothing touches the strip and it stopped moving. */
  function releaseSoon() {
    clearTimeout(scrollIdle);
    scrollIdle = setTimeout(() => {
      if (pointersDown === 0 && !mouseDown) userScrolling = false;
    }, 150);
  }

  // Mouse: drag the strip to scrub, like a finger swipe (touch scrolls natively).
  let drag = $state<{ x: number; scrollLeft: number; moved: boolean } | null>(null);

  function onMouseDown(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    mouseDown = true;
    startUserScroll();
    drag = { x: e.clientX, scrollLeft: scroller.scrollLeft, moved: false };
  }

  function onMouseMove(e: PointerEvent) {
    if (!drag || e.pointerType !== 'mouse') return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 4) return; // a click, not a drag
    drag.moved = true;
    e.preventDefault();
    scroller.scrollLeft = drag.scrollLeft - dx;
  }

  function onMouseUp(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || !mouseDown) return;
    mouseDown = false;
    releaseSoon();
    if (!drag?.moved) {
      drag = null;
      return;
    }
    drag = null;
    // The click that ends a drag doesn't select the clip under the mouse.
    const swallow = (c: MouseEvent) => c.stopPropagation();
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
  }

  // --- pinch zoom (touch) and Ctrl+wheel (desktop) ---

  let pinch: { dist: number; pxPerS: number } | null = null;

  function touchDist(e: TouchEvent): number {
    const [a, b] = [e.touches[0]!, e.touches[1]!];
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }

  function onTouchStart(e: TouchEvent) {
    pointersDown = e.touches.length;
    startUserScroll();
    if (e.touches.length === 2) pinch = { dist: touchDist(e), pxPerS };
  }

  function onTouchMove(e: TouchEvent) {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    zoomTo(pinch.pxPerS * (touchDist(e) / pinch.dist));
  }

  function onTouchEnd(e: TouchEvent) {
    pointersDown = e.touches.length;
    if (e.touches.length < 2) pinch = null;
    if (pointersDown === 0) releaseSoon();
  }

  function onWheel(e: WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      zoomTo(pxPerS * Math.exp(-e.deltaY * 0.01));
      return;
    }
    startUserScroll();
    releaseSoon();
  }

  /** Zooms around the playhead (the centre), which stays on the same time. */
  function zoomTo(next: number) {
    pxPerS = clamp(next, MIN_PX_PER_S, MAX_PX_PER_S);
    settingScroll = true;
    queueMicrotask(() => {
      if (scroller) scroller.scrollLeft = time * (pxPerS / SECOND);
    });
  }

  // Pinch needs a non-passive listener to stop the page from zooming.
  $effect(() => {
    if (!scroller) return;
    scroller.addEventListener('touchmove', onTouchMove, { passive: false });
    scroller.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      scroller.removeEventListener('touchmove', onTouchMove);
      scroller.removeEventListener('wheel', onWheel);
    };
  });

  // --- trim handles ---

  let trim: { id: string; edge: Edge; startX: number; edgeTime: Micros; speed: number; pointerId: number } | null = null;

  function onHandleDown(e: PointerEvent, clip: Clip, edge: Edge) {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    trim = { id: clip.id, edge, startX: e.clientX, edgeTime: edge === 'start' ? clip.in : clip.out, speed: clip.speed, pointerId: e.pointerId };
  }

  function onHandleMove(e: PointerEvent) {
    if (!trim || e.pointerId !== trim.pointerId) return;
    // Pixels are timeline time; the clip's speed turns that into time in its source.
    ontrim(trim.id, trim.edge, trim.edgeTime + ((e.clientX - trim.startX) / px) * trim.speed);
  }

  function onHandleUp(e: PointerEvent) {
    if (!trim || e.pointerId !== trim.pointerId) return;
    trim = null;
    ontrimend();
  }

  // --- transitions ---

  const KINDS: { kind: TransitionKind | null; label: string; icon: string }[] = [
    { kind: null, label: 'Cut', icon: mdiContentCut },
    { kind: 'dissolve', label: 'Dissolve', icon: mdiGradientHorizontal },
    { kind: 'black', label: 'Black', icon: mdiSquare },
    { kind: 'white', label: 'White', icon: mdiSquareOutline },
  ];
  const iconOf = (t: Transition | null) => KINDS.find((k) => k.kind === (t?.kind ?? null))!.icon;

  let root: HTMLDivElement;
  let menu = $state<{ id: string; left: number } | null>(null);
  const menuClip = $derived(menu ? project.clips.find((c) => c.id === menu!.id) ?? null : null);
  /** The length a newly picked transition gets: the last one chosen. */
  let lastDuration = DEFAULT_TRANSITION;

  function openMenu(e: MouseEvent, clip: Clip) {
    e.stopPropagation();
    if (menu?.id === clip.id) {
      menu = null;
      return;
    }
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const outer = root.getBoundingClientRect();
    menu = { id: clip.id, left: box.left + box.width / 2 - outer.left };
  }

  function pick(kind: TransitionKind | null) {
    if (!menuClip) return;
    const duration = menuClip.transition?.duration ?? lastDuration;
    ontransition(menuClip.id, kind ? { kind, duration } : null);
  }

  function setDuration(seconds: number) {
    if (!menuClip?.transition) return;
    lastDuration = Math.round(seconds * SECOND);
    ontransition(menuClip.id, { ...menuClip.transition, duration: lastDuration }, `transition:${menuClip.id}`);
  }

  function onWindowDown(e: PointerEvent) {
    if (menu && !(e.target as HTMLElement).closest?.('.transition-menu, .junction')) menu = null;
  }

  // --- ruler ---

  const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  const ticks = $derived.by(() => {
    if (!pxPerS) return [] as { left: number; label: string }[];
    const step = STEPS.find((s) => s * pxPerS >= 64) ?? 600;
    const out: { left: number; label: string }[] = [];
    for (let s = 0; s * SECOND <= duration; s += step) out.push({ left: s * pxPerS, label: formatTime(s * SECOND, step < 1 ? 1 : 0) });
    return out;
  });
</script>

<svelte:window
  onpointermove={onMouseMove}
  onpointerup={onMouseUp}
  onpointercancel={onMouseUp}
  onpointerdown={onWindowDown}
  onkeydown={(e) => e.key === 'Escape' && (menu = null)}
/>

<div class="timeline" bind:clientWidth={viewW} bind:this={root}>
  <div
    class="scroller"
    class:playing
    role="slider"
    tabindex="-1"
    aria-label="Timeline: swipe or drag to move the playhead, pinch to zoom"
    aria-valuemin={0}
    aria-valuemax={duration}
    aria-valuenow={time}
    aria-valuetext={formatTime(time)}
    bind:this={scroller}
    onscroll={onScroll}
    ontouchstart={onTouchStart}
    ontouchend={onTouchEnd}
    ontouchcancel={onTouchEnd}
    class:dragging={drag?.moved}
    onpointerdown={onMouseDown}
  >
    <div class="track" style:width="{duration * px + viewW}px">
      <div class="ruler">
        {#each ticks as tick (tick.left)}
          <span class="tick" style:left="{pad + tick.left}px">{tick.label}</span>
        {/each}
      </div>
      {#each project.clips as clip, i (clip.id)}
        {@const selected = clip.id === selectedId}
        <div
          class="clip"
          class:selected
          class:image={clip.kind === 'image'}
          style:left="{pad + spans[i]!.from * px}px"
          style:width="{Math.max(2, (spans[i]!.to - spans[i]!.from) * px)}px"
          style:height="{HEIGHT}px"
          style:background-image="url({thumbnailUrl(clip.assetId)})"
          role="button"
          tabindex="0"
          aria-label="{clip.kind === 'image' ? 'Photo' : 'Video'} clip {i + 1}"
          onclick={() => onselect(clip.id)}
          onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && onselect(clip.id)}
        >
          {#if (clip.audio.muted && clip.kind === 'video') || clip.speed !== 1}
            <span class="badge">{[clip.speed !== 1 ? `${clip.speed}×` : '', clip.audio.muted && clip.kind === 'video' ? 'muted' : ''].filter(Boolean).join(' · ')}</span>
          {/if}
          {#if selected}
            <div
              class="handle start"
              role="slider"
              tabindex="-1"
              aria-label="Trim start"
              aria-valuenow={clip.in}
              onpointerdown={(e) => onHandleDown(e, clip, 'start')}
              onpointermove={onHandleMove}
              onpointerup={onHandleUp}
              onpointercancel={onHandleUp}
            ></div>
            <div
              class="handle end"
              role="slider"
              tabindex="-1"
              aria-label="Trim end"
              aria-valuenow={clip.out}
              onpointerdown={(e) => onHandleDown(e, clip, 'end')}
              onpointermove={onHandleMove}
              onpointerup={onHandleUp}
              onpointercancel={onHandleUp}
            ></div>
          {/if}
        </div>
      {/each}
      {#each project.clips.slice(0, -1) as clip, i (clip.id)}
        {@const cut = spans[i]!.to}
        <!-- Beside the selected clip's trim handle rather than on it. -->
        {@const shift = clip.id === selectedId ? 22 : project.clips[i + 1]!.id === selectedId ? -22 : 0}
        {@const overlap = overlapAfter(project, i)}
        {#if overlap > 0}
          <div class="overlap" style:left="{pad + (cut - overlap / 2) * px}px" style:width="{overlap * px}px" style:height="{HEIGHT}px" aria-hidden="true"></div>
        {/if}
        <button
          class="junction"
          class:set={!!clip.transition}
          class:open={menu?.id === clip.id}
          style:left="{pad + cut * px + shift}px"
          style:top="{28 + HEIGHT / 2}px"
          aria-label="Transition after clip {i + 1}: {KINDS.find((k) => k.kind === (clip.transition?.kind ?? null))!.label}"
          aria-expanded={menu?.id === clip.id}
          onpointerdown={(e) => e.stopPropagation()}
          onclick={(e) => openMenu(e, clip)}
        >
          <span class="dot">
            {#if clip.transition?.kind === 'black' || clip.transition?.kind === 'white'}
              <span class="swatch small {clip.transition.kind}"></span>
            {:else}
              <Icon path={clip.transition ? iconOf(clip.transition) : mdiPlus} size={14} />
            {/if}
          </span>
        </button>
      {/each}
    </div>
  </div>
  <div class="playhead" aria-hidden="true"></div>
  {#if menu && menuClip}
    {@const current = menuClip.transition}
    <div class="transition-menu" role="dialog" aria-label="Transition" style:left="{Math.min(Math.max(8, menu.left - 150), Math.max(8, viewW - 308))}px">
      <div class="kinds">
        {#each KINDS as k (k.label)}
          <button class:active={(current?.kind ?? null) === k.kind} onclick={() => pick(k.kind)}>
            {#if k.kind === 'black' || k.kind === 'white'}
              <span class="swatch {k.kind}"></span>
            {:else}
              <Icon path={k.icon} size={20} />
            {/if}
            <span>{k.label}</span>
          </button>
        {/each}
      </div>
      {#if current}
        <Slider
          label="Duration"
          value={current.duration / SECOND}
          min={MIN_TRANSITION / SECOND}
          max={MAX_TRANSITION / SECOND}
          step={0.1}
          reset={DEFAULT_TRANSITION / SECOND}
          format={(v) => `${v.toFixed(1)} s`}
          oninput={setDuration}
        />
      {/if}
      <button class="all" onclick={() => { ontransitionall(current); menu = null; }}>
        {current ? 'Apply to all cuts' : 'Remove all transitions'}
      </button>
    </div>
  {/if}
</div>

<style>
  .timeline {
    position: relative;
    background: var(--panel);
    border-top: 1px solid var(--line);
    border-bottom: 1px solid var(--line);
  }
  .scroller {
    overflow-x: auto;
    overflow-y: hidden;
    /* Horizontal swipes scroll natively; pinches are handled here (no page zoom). */
    touch-action: pan-x;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
    cursor: grab;
    user-select: none;
  }
  .scroller.dragging {
    cursor: grabbing;
  }
  .scroller::-webkit-scrollbar {
    display: none;
  }
  .track {
    position: relative;
    height: 104px;
  }
  .ruler {
    position: absolute;
    inset: 0 0 auto 0;
    height: 22px;
    color: var(--muted);
    font-size: 11px;
  }
  .tick {
    position: absolute;
    top: 4px;
    padding-left: 3px;
    border-left: 1px solid var(--line);
    white-space: nowrap;
  }
  .clip {
    position: absolute;
    top: 28px;
    border-radius: 6px;
    background-color: #2d2d2d;
    background-size: auto 100%;
    background-repeat: repeat-x;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.15);
    overflow: visible;
  }
  .clip.image {
    background-repeat: no-repeat;
    background-size: cover;
    background-position: center;
  }
  .clip.selected {
    box-shadow:
      inset 0 0 0 3px var(--accent),
      0 0 0 1px #000;
    z-index: 1;
  }
  .badge {
    position: absolute;
    left: 4px;
    bottom: 3px;
    font-size: 10px;
    padding: 1px 4px;
    border-radius: 4px;
    background: rgba(0, 0, 0, 0.6);
  }
  .handle {
    position: absolute;
    top: -4px;
    bottom: -4px;
    width: 22px;
    background: var(--accent);
    touch-action: none;
    cursor: ew-resize;
  }
  .handle::after {
    content: '';
    position: absolute;
    left: 9px;
    top: 30%;
    bottom: 30%;
    width: 4px;
    border-radius: 2px;
    background: #fff;
  }
  .handle.start {
    left: -22px;
    border-radius: 8px 0 0 8px;
  }
  .handle.end {
    right: -22px;
    border-radius: 0 8px 8px 0;
  }
  .overlap {
    position: absolute;
    top: 28px;
    margin: 0;
    background: repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.28) 0 4px, rgba(0, 0, 0, 0.25) 4px 8px);
    border-radius: 3px;
    pointer-events: none;
    z-index: 2;
  }
  /* A 44 px target around a small dot on the cut. */
  .junction {
    position: absolute;
    width: 44px;
    height: 44px;
    min-width: 0;
    min-height: 0;
    margin: -22px 0 0 -22px;
    padding: 0;
    background: transparent;
    border-radius: 50%;
    z-index: 3;
  }
  .junction .dot {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 6px;
    background: #f2f2f2;
    color: #111;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.7);
  }
  .junction.set .dot,
  .junction.open .dot {
    background: var(--accent);
    color: #fff;
  }
  .transition-menu {
    position: absolute;
    bottom: calc(100% + 6px);
    width: 300px;
    max-width: calc(100% - 16px);
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border-radius: 12px;
    background: var(--panel-2);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.6);
    z-index: 20;
  }
  .kinds {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4px;
  }
  .kinds button {
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding: 6px 0;
    font-size: 12px;
    background: var(--panel);
  }
  .kinds button.active {
    background: var(--accent);
    color: #fff;
  }
  .swatch {
    width: 18px;
    height: 18px;
    margin: 1px;
    border-radius: 4px;
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.6);
  }
  .swatch.small {
    width: 12px;
    height: 12px;
  }
  .swatch.black {
    background: #000;
  }
  .swatch.white {
    background: #fff;
  }
  .all {
    font-size: 13px;
    background: var(--panel);
  }
  .playhead {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: 2px;
    margin-left: -1px;
    background: #fff;
    pointer-events: none;
    box-shadow: 0 0 4px rgba(0, 0, 0, 0.8);
  }
</style>
