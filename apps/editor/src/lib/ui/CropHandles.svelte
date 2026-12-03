<script lang="ts">
  // The crop box on the preview, while cropping on the picture (the Crop tab): the clip's whole
  // picture shows (turned and flipped, not straightened), the part outside the crop shaded. The
  // crop is in the turned and flipped picture (the shader mirrors after cropping), so it maps
  // straight onto what shows. Drag
  // inside the box to move it, a handle to resize it; with `lock`, it keeps the video's shape.
  // Ported from immich-raw's CropOverlay. Each drag is one undo step (its own history key).
  import { dragCrop, placement, rotatedSize, type CropGrip } from '@immich-video/render';
  import type { Clip, Crop } from '@immich-video/timeline';

  let {
    clip,
    width,
    height,
    lock,
    onchange,
    ondone,
  }: {
    clip: Clip;
    /** The preview's size in CSS pixels. */
    width: number;
    height: number;
    /** Keep the crop in the shape of the canvas (width / height of the preview). */
    lock: boolean;
    onchange: (crop: Crop, key: string) => void;
    ondone: () => void;
  } = $props();

  const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 };
  const HANDLES: CropGrip[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

  const turned = $derived(rotatedSize(clip.source.width, clip.source.height, clip.transform.rotate));
  /** Where the whole picture shows on the preview, in CSS pixels. */
  const pic = $derived.by(() => {
    const p = placement(clip.source.width, clip.source.height, clip.transform.rotate, FULL, width / Math.max(1, height), 1);
    return { x: p.x * width, y: p.y * height, w: p.w * width, h: p.h * height };
  });
  /** The crop on the preview, in CSS pixels. */
  const box = $derived.by(() => {
    const c = clip.transform.crop;
    return { left: pic.x + c.x * pic.w, top: pic.y + c.y * pic.h, width: c.w * pic.w, height: c.h * pic.h };
  });

  let drag = $state<{ grip: CropGrip; x: number; y: number; start: Crop; pointerId: number; key: string } | null>(null);
  let gestures = 0;

  function start(grip: CropGrip, e: PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag = { grip, x: e.clientX, y: e.clientY, start: clip.transform.crop, pointerId: e.pointerId, key: `crop:${clip.id}:${++gestures}` };
  }

  function move(e: PointerEvent) {
    const d = drag;
    if (!d || e.pointerId !== d.pointerId) return;
    // In the picture as it shows; the shape in picture units: the canvas's × the picture's height / width.
    const aspect = lock ? (width / Math.max(1, height)) * (turned.height / Math.max(1, turned.width)) : null;
    const next = dragCrop(d.start, d.grip, (e.clientX - d.x) / pic.w, (e.clientY - d.y) / pic.h, aspect);
    onchange(next, d.key);
  }

  function end(e: PointerEvent) {
    if (drag && e.pointerId === drag.pointerId) drag = null;
  }
</script>

<div class="overlay" role="presentation">
  <svg {width} {height} class="shade" aria-hidden="true">
    <path
      fill-rule="evenodd"
      d="M0 0H{width}V{height}H0Z M{box.left} {box.top}h{box.width}v{box.height}h{-box.width}Z"
      fill="rgba(0,0,0,0.62)"
    />
  </svg>
  <div
    class="box"
    role="presentation"
    style:left="{box.left}px"
    style:top="{box.top}px"
    style:width="{box.width}px"
    style:height="{box.height}px"
    onpointerdown={(e) => start('move', e)}
    onpointermove={move}
    onpointerup={end}
    onpointercancel={end}
  >
    <div class="grid" class:visible={!!drag}>
      <i style:left="33.333%" class="v"></i><i style:left="66.666%" class="v"></i>
      <i style:top="33.333%" class="h"></i><i style:top="66.666%" class="h"></i>
    </div>
    {#each HANDLES as h (h)}
      <span class="handle {h}" role="presentation" onpointerdown={(e) => start(h, e)} onpointermove={move} onpointerup={end} onpointercancel={end}></span>
    {/each}
  </div>
  <button class="done" onclick={ondone}>Done</button>
</div>

<style>
  .overlay {
    position: absolute;
    inset: 0;
    touch-action: none;
  }
  .shade {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .box {
    position: absolute;
    outline: 1px solid rgba(255, 255, 255, 0.85);
    cursor: move;
  }
  .grid i {
    position: absolute;
    background: rgba(255, 255, 255, 0.28);
  }
  .grid .v {
    top: 0;
    bottom: 0;
    width: 1px;
  }
  .grid .h {
    left: 0;
    right: 0;
    height: 1px;
  }
  .grid {
    opacity: 0.45;
  }
  .grid.visible {
    opacity: 1;
  }
  /* The handles sit inside the box's corners and edges: at the picture's edge, half of one outside
     the box would be cut off by the preview (or covered by the transport under it). */
  .handle {
    position: absolute;
    width: 18px;
    height: 18px;
    --half: -9px;
  }
  .handle::after {
    content: '';
    position: absolute;
    inset: 3px;
    background: #fff;
    box-shadow: 0 0 2px rgba(0, 0, 0, 0.8);
  }
  /* Touch: a finger-sized grab area around the same small square. */
  @media (pointer: coarse) {
    .handle {
      width: 36px;
      height: 36px;
      --half: -18px;
    }
    .handle::after {
      inset: 12px;
    }
  }
  .nw { left: 0; top: 0; cursor: nwse-resize; }
  .n { left: 50%; top: 0; margin-left: var(--half); cursor: ns-resize; }
  .ne { right: 0; top: 0; cursor: nesw-resize; }
  .e { right: 0; top: 50%; margin-top: var(--half); cursor: ew-resize; }
  .se { right: 0; bottom: 0; cursor: nwse-resize; }
  .s { left: 50%; bottom: 0; margin-left: var(--half); cursor: ns-resize; }
  .sw { left: 0; bottom: 0; cursor: nesw-resize; }
  .w { left: 0; top: 50%; margin-top: var(--half); cursor: ew-resize; }
  .done {
    position: absolute;
    right: 8px;
    top: 8px;
    min-height: 32px;
    padding: 4px 14px;
    font-size: 13px;
    background: var(--accent);
    color: #fff;
    border-radius: 16px;
    z-index: 2;
  }
</style>
