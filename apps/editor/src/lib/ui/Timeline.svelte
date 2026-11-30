<script lang="ts">
  // The timeline, built for thumbs:
  // - the playhead stays in the centre; swiping the strip under it scrubs (native scrolling, so
  //   it has momentum on phones), and so does dragging it with the mouse;
  // - two fingers pinch to zoom (Ctrl/⌘ + wheel on desktop);
  // - tap a clip to select it; drag the selected clip's handles to trim it.
  import { clipLength, clipStarts, formatTime, projectDuration, type Clip, type Edge, type Micros, type Project, SECOND } from '@immich-video/timeline';
  import { thumbnailUrl } from '../api.ts';

  let {
    project,
    time,
    playing,
    selectedId,
    onseek,
    onselect,
    ontrim,
    ontrimend,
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
  } = $props();

  const HEIGHT = 64;
  const MIN_PX_PER_S = 4;
  const MAX_PX_PER_S = 600;

  let scroller: HTMLDivElement;
  let viewW = $state(0);
  /** Zoom: pixels per second. Starts with the whole project in view. */
  let pxPerS = $state(0);

  const duration = $derived(projectDuration(project));
  const starts = $derived(clipStarts(project));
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

<svelte:window onpointermove={onMouseMove} onpointerup={onMouseUp} onpointercancel={onMouseUp} />

<div class="timeline" bind:clientWidth={viewW}>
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
          style:left="{pad + starts[i]! * px}px"
          style:width="{Math.max(2, clipLength(clip) * px)}px"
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
    </div>
  </div>
  <div class="playhead" aria-hidden="true"></div>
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
