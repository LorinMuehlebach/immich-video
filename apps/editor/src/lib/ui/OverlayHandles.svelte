<script lang="ts">
  // On top of the preview: a box around the selected overlay with handles, and the gestures.
  //  - tap an overlay to select it (the selected one first, then from the top); tap elsewhere to
  //    play or pause, as the preview did before;
  //  - drag an overlay to move it (snaps to the centre lines, which then show);
  //  - drag a corner to scale it, the round handle on the stick to turn it (snaps to 45° steps);
  //  - two fingers anywhere: scale, turn and move the selected overlay together;
  //  - double-click (double-tap) a text to type in it, on the picture: a text field lies over the
  //    drawn text in the same font, size and turn, with its own letters invisible, so what shows
  //    is the real rendering (updated as you type) with the field's caret and selection on top.
  // The overlays themselves are drawn by the renderer; this layer only draws the box. Each gesture
  // is one undo step (its own history key).
  import { angleOf, boxContains, overlayFontCss, safeZone, snapAngle, snapTo, TEXT_LINE, TEXT_PAD, type OverlayBox, type OverlayRasterizer } from '@immich-video/render';
  import { flushSync } from 'svelte';
  import { overlayStateAt, updateOverlay, type Micros, type Overlay, type OverlayChange, type Project } from '@immich-video/timeline';
  import { mdiRotateRight } from '@mdi/js';
  import Icon from './Icon.svelte';

  let {
    project,
    time,
    selectedId,
    rasterizer,
    width,
    height,
    bufferWidth,
    bufferHeight,
    version,
    onselect,
    onchange,
    ontap,
    onstart,
    guides: showGuides = false,
  }: {
    project: Project;
    time: Micros;
    /** The overlay to draw the box around; null: none. */
    selectedId: string | null;
    rasterizer: OverlayRasterizer;
    /** The preview's size in CSS pixels, and its drawing buffer's (where the rasteriser works). */
    width: number;
    height: number;
    bufferWidth: number;
    bufferHeight: number;
    /** Changes when the overlays' pictures may have (fonts or photos arrived). */
    version: number;
    onselect: (id: string) => void;
    onchange: (next: Project, key: string) => void;
    /** A tap outside the overlays. */
    ontap: () => void;
    /** A gesture on an overlay starts (to pause playback). */
    onstart: () => void;
    /** Show where social apps put their buttons on a tall video (the Text tab is open). */
    guides?: boolean;
  } = $props();

  const safe = $derived(showGuides ? safeZone(bufferWidth, bufferHeight) : null);

  type Point = { x: number; y: number };
  const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  /** Snapping distance to the centre lines, in CSS pixels. */
  const SNAP_PX = 6;

  /** An overlay's box in CSS pixels at the playhead; null when it isn't showing then. */
  function cssBox(o: Overlay): OverlayBox | null {
    const state = overlayStateAt(o, time);
    if (!state) return null;
    const b = rasterizer.box(o, state, bufferWidth, bufferHeight);
    if (!b) return null;
    const kx = width / Math.max(1, bufferWidth);
    const ky = height / Math.max(1, bufferHeight);
    return { cx: b.cx * kx, cy: b.cy * ky, w: b.w * kx, h: b.h * ky, rotate: b.rotate };
  }

  const selected = $derived(project.overlays.find((o) => o.id === selectedId) ?? null);
  /** The text being typed in on the picture; null: none. */
  let editing = $state<string | null>(null);
  const edited = $derived(selected && selected.kind === 'text' && selected.id === editing ? selected : null);
  /** The edited text's font size in CSS pixels. */
  const fontPx = $derived(edited ? edited.size * Math.min(width, height) : 0);
  const box = $derived.by((): OverlayBox | null => {
    void version;
    if (!selected) return null;
    const b = cssBox(selected);
    if (b || !edited) return b;
    // An empty text draws nothing: a box one letter wide, so the caret has somewhere to be.
    const state = overlayStateAt(edited, time);
    if (!state) return null;
    const pad = TEXT_PAD * fontPx;
    return { cx: edited.x * width, cy: (edited.y + state.dy) * height, w: fontPx + 2 * pad, h: TEXT_LINE * fontPx + 2 * pad, rotate: edited.rotate };
  });
  let field = $state<HTMLTextAreaElement>();
  // Stop editing when the text is no longer the selected one (another picked, deleted, undone).
  $effect(() => {
    if (editing && !edited) editing = null;
  });
  // The field never scrolls: it grows with the text (the box is the drawn text's).
  $effect(() => {
    void box;
    if (field) {
      field.scrollTop = 0;
      field.scrollLeft = 0;
    }
  });

  /** Opens the text field. Synchronous within the tap, so phones show the keyboard. */
  function startEditing(o: Overlay) {
    if (o.kind !== 'text') return;
    flushSync(() => (editing = o.id));
    if (!field) return;
    field.focus();
    // The default text is meant to be replaced; a real one is added to.
    if (o.text === 'Text') field.select();
    else field.setSelectionRange(o.text.length, o.text.length);
  }

  function stopEditing() {
    editing = null;
  }

  /** The last tap on an overlay, to tell a double tap. */
  let lastTap: { id: string; at: number; p: Point } | null = null;
  /** The turn handle goes under the box when there is no room above it. */
  const handleBelow = $derived(!!box && box.cy - box.h / 2 < 48);

  let layer: HTMLDivElement;
  const pointers = new Map<number, Point>();
  interface Gesture {
    kind: 'move' | 'scale' | 'rotate' | 'pinch' | 'tap';
    /** The overlay as it was when the gesture started. */
    start: Overlay | null;
    /** Where it started (the fingers' midpoint for a pinch). */
    from: Point;
    /** The box's centre (scale, turn). */
    centre: Point;
    /** A pinch's finger distance and angle at the start. */
    span: number;
    angle: number;
    key: string;
    moved: boolean;
  }
  let gesture: Gesture | null = null;
  let count = 0;
  let guides = $state({ v: false, h: false });

  const at = (e: PointerEvent): Point => {
    const r = layer.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  /** The overlay under `p`: the selected one first (with room for a finger), then from the top. */
  function hit(p: Point): Overlay | null {
    if (selected && box && boxContains(box, p.x, p.y, 12)) return selected;
    for (let i = project.overlays.length - 1; i >= 0; i--) {
      const o = project.overlays[i]!;
      const b = cssBox(o);
      if (b && boxContains(b, p.x, p.y)) return o;
    }
    return null;
  }

  function begin(kind: Gesture['kind'], start: Overlay | null, from: Point, extra: Partial<Gesture> = {}) {
    gesture = { kind, start, from, centre: from, span: 1, angle: 0, key: `ogesture:${start?.id}:${++count}`, moved: false, ...extra };
    if (start) onstart();
  }

  function down(e: PointerEvent) {
    // Taps in the text field place the caret; any other tap ends editing (and only that).
    if ((e.target as Element).closest('textarea')) return;
    if (editing) {
      field?.blur();
      stopEditing();
      return;
    }
    const p = at(e);
    pointers.set(e.pointerId, p);
    layer.setPointerCapture(e.pointerId);
    if (pointers.size === 2) {
      // Second finger: pinch the selected overlay (or the one the first finger is on).
      const target = gesture?.start ?? selected;
      if (!target) return;
      const [a, b] = [...pointers.values()] as [Point, Point];
      const now = project.overlays.find((o) => o.id === target.id) ?? target;
      begin('pinch', now, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, { span: Math.max(1, dist(a, b)), angle: angleOf(a.x, a.y, b.x, b.y), moved: true });
      return;
    }
    if (pointers.size > 2) return;
    const handle = (e.target as Element).closest<HTMLElement>('[data-handle]')?.dataset.handle;
    if (handle && selected && box) {
      e.preventDefault();
      begin(handle === 'rotate' ? 'rotate' : 'scale', selected, p, { centre: { x: box.cx, y: box.cy } });
      return;
    }
    const o = hit(p);
    if (o) {
      if (o.id !== selectedId) onselect(o.id);
      begin('move', o, p);
    } else begin('tap', null, p);
  }

  function move(e: PointerEvent) {
    if (!pointers.has(e.pointerId) || !gesture) return;
    const p = at(e);
    pointers.set(e.pointerId, p);
    const g = gesture;
    if (!g.moved && dist(p, g.from) < 4) return;
    g.moved = true;
    const o = g.start;
    if (g.kind === 'tap' || !o) return;
    let change: OverlayChange;
    if (g.kind === 'move') {
      const x = snapTo(o.x + (p.x - g.from.x) / width, 0.5, SNAP_PX / width);
      const y = snapTo(o.y + (p.y - g.from.y) / height, 0.5, SNAP_PX / height);
      guides = { v: x === 0.5, h: y === 0.5 };
      change = { x, y };
    } else if (g.kind === 'scale') {
      change = { size: (o.size * dist(g.centre, p)) / Math.max(1, dist(g.centre, g.from)) };
    } else if (g.kind === 'rotate') {
      change = { rotate: snapAngle(o.rotate + angleOf(g.centre.x, g.centre.y, p.x, p.y) - angleOf(g.centre.x, g.centre.y, g.from.x, g.from.y)) };
    } else {
      const [a, b] = [...pointers.values()] as [Point, Point];
      if (!b) return;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      change = {
        size: (o.size * dist(a, b)) / g.span,
        rotate: snapAngle(o.rotate + angleOf(a.x, a.y, b.x, b.y) - g.angle),
        x: o.x + (mid.x - g.from.x) / width,
        y: o.y + (mid.y - g.from.y) / height,
      };
    }
    onchange(updateOverlay(project, o.id, change), g.key);
  }

  function up(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return;
    if (gesture?.kind === 'tap' && !gesture.moved && pointers.size === 0) ontap();
    if (gesture?.kind === 'move' && !gesture.moved && pointers.size === 0 && gesture.start) {
      // A tap on an overlay: the second within 400 ms (and near the first) edits a text.
      const o = gesture.start;
      const p = at(e);
      const now = performance.now();
      if (lastTap && lastTap.id === o.id && now - lastTap.at < 400 && dist(lastTap.p, p) < 24) {
        lastTap = null;
        gesture = null;
        startEditing(project.overlays.find((x) => x.id === o.id) ?? o);
        return;
      }
      lastTap = { id: o.id, at: now, p };
    }
    // A pinch ends when either finger lifts (the other doesn't start a drag).
    if (pointers.size === 0 || gesture?.kind === 'pinch') {
      gesture = null;
      guides = { v: false, h: false };
    }
  }
</script>

<div class="layer" bind:this={layer} role="presentation" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
  {#if safe}
    <!-- Outside the dashed frame, TikTok / Reels / Shorts put their buttons and captions. -->
    <div class="safe" aria-hidden="true">
      <div class="safe-box" style:inset="{safe.top * 100}% {safe.right * 100}% {safe.bottom * 100}% {safe.left * 100}%"></div>
      <span class="safe-note" style:height="{safe.bottom * 100}%">TikTok / Reels buttons</span>
    </div>
  {/if}
  {#if guides.v}<div class="guide v"></div>{/if}
  {#if guides.h}<div class="guide h"></div>{/if}
  {#if box}
    <div
      class="sel"
      class:below={handleBelow}
      class:editing={!!edited}
      style:left="{box.cx - box.w / 2}px"
      style:top="{box.cy - box.h / 2}px"
      style:width="{box.w}px"
      style:height="{box.h}px"
      style:transform="rotate({box.rotate}deg)"
    >
      {#each ['nw', 'ne', 'sw', 'se'] as corner (corner)}
        <span class="handle corner {corner}" data-handle="scale" title="Drag to resize"></span>
      {/each}
      <span class="stick"></span>
      <span class="handle turn" data-handle="rotate" title="Drag to rotate"><Icon path={mdiRotateRight} size={14} /></span>
      {#if edited}
        {@const o = edited}
        <textarea
          bind:this={field}
          value={o.text}
          aria-label="Text"
          spellcheck="false"
          style:font={overlayFontCss(o.font, fontPx)}
          style:line-height={TEXT_LINE}
          style:padding="{TEXT_PAD * fontPx}px"
          style:text-align={o.align}
          oninput={(e) => onchange(updateOverlay(project, o.id, { text: e.currentTarget.value }), `otext:${o.id}`)}
          onblur={stopEditing}
          onkeydown={(e) => {
            if (e.key === 'Escape') e.currentTarget.blur();
          }}
        ></textarea>
      {/if}
    </div>
  {/if}
</div>

<style>
  .layer {
    position: absolute;
    inset: 0;
    /* The gestures are ours: no scrolling or zooming the page from the picture. */
    touch-action: none;
  }
  .sel {
    position: absolute;
    border: 1.5px solid #fff;
    outline: 1px solid #0006;
    border-radius: 2px;
    cursor: move;
    transform-origin: center;
  }
  .handle {
    position: absolute;
    box-sizing: border-box;
    background: #fff;
    border: 2px solid var(--accent);
    border-radius: 50%;
    box-shadow: 0 1px 3px #0008;
  }
  /* A bigger area to grab than the dot shows (fingers). */
  .handle::before {
    content: '';
    position: absolute;
    inset: -12px;
  }
  .corner {
    width: 14px;
    height: 14px;
  }
  .nw {
    left: -8px;
    top: -8px;
    cursor: nwse-resize;
  }
  .ne {
    right: -8px;
    top: -8px;
    cursor: nesw-resize;
  }
  .sw {
    left: -8px;
    bottom: -8px;
    cursor: nesw-resize;
  }
  .se {
    right: -8px;
    bottom: -8px;
    cursor: nwse-resize;
  }
  .turn {
    width: 26px;
    height: 26px;
    left: 50%;
    top: -42px;
    margin-left: -13px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--accent);
    cursor: grab;
  }
  .turn :global(svg) {
    pointer-events: none;
  }
  .stick {
    position: absolute;
    left: 50%;
    top: -16px;
    width: 1.5px;
    height: 16px;
    margin-left: -0.75px;
    background: #fff;
    pointer-events: none;
  }
  .below .turn {
    top: auto;
    bottom: -42px;
  }
  .below .stick {
    top: auto;
    bottom: -16px;
  }
  /* While typing: no handles, and the field over the drawn text. */
  .editing {
    border-style: dashed;
    cursor: text;
  }
  .editing .handle,
  .editing .stick {
    display: none;
  }
  textarea {
    position: absolute;
    inset: 0;
    margin: 0;
    border: 0;
    outline: 0;
    resize: none;
    overflow: hidden;
    white-space: pre;
    box-sizing: border-box;
    background: transparent;
    /* The letters are the renderer's; the field shows only its caret and selection. */
    color: transparent;
    caret-color: var(--accent);
    user-select: text;
    -webkit-user-select: text;
    touch-action: manipulation;
  }
  textarea::selection {
    background: #4f8cff66;
    color: transparent;
  }
  .safe {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .safe-box {
    position: absolute;
    border: 1px dashed rgba(255, 255, 255, 0.55);
    box-shadow: 0 0 0 100vmax rgba(0, 0, 0, 0.22);
  }
  .safe-note {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 10px;
    color: rgba(255, 255, 255, 0.6);
    text-shadow: 0 1px 2px #000;
  }
  .guide {
    position: absolute;
    background: #ff2d92;
    pointer-events: none;
  }
  .guide.v {
    left: 50%;
    top: 0;
    bottom: 0;
    width: 1px;
  }
  .guide.h {
    top: 50%;
    left: 0;
    right: 0;
    height: 1px;
  }
</style>
