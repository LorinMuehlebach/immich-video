<script lang="ts">
  // The preview: the project's canvas fitted into the available space, drawn by the WebGL renderer
  // from the player's current source. The <video>/<img> sources stay in the page (browsers stop
  // decoding detached or display:none media) but are invisible.
  import { FrameRenderer, OverlayRasterizer } from '@immich-video/render';
  import { untrack } from 'svelte';
  import type { Project } from '@immich-video/timeline';
  import OverlayHandles from './OverlayHandles.svelte';
  import CropHandles from './CropHandles.svelte';
  import type { Clip, Crop } from '@immich-video/timeline';
  import type { Player } from '../player.svelte.ts';
  import { lutLibrary } from '../luts.svelte.ts';
  import { loadFonts } from '../fonts.ts';
  import { overlayImages } from '../overlay-images.svelte.ts';

  let {
    player,
    project,
    selectedOverlayId = null,
    onselectoverlay = () => {},
    onchange = () => {},
    guides = false,
    cropClipId = null,
    cropLock = true,
    oncrop = () => {},
    oncropdone = () => {},
  }: {
    player: Player;
    project: Project;
    /** The overlay with a box and handles around it; null: none. */
    selectedOverlayId?: string | null;
    onselectoverlay?: (id: string) => void;
    /** An overlay moved, scaled or turned on the picture. */
    onchange?: (next: Project, key: string) => void;
    /** Show the safe-zone guide on tall videos. */
    guides?: boolean;
    /** Cropping this clip on the picture: it shows whole, with the crop box; no overlays. */
    cropClipId?: string | null;
    /** The crop keeps the video's shape. */
    cropLock?: boolean;
    oncrop?: (clipId: string, crop: Crop, key: string) => void;
    oncropdone?: () => void;
  } = $props();

  const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 };
  const cropClip = $derived(cropClipId ? (project.clips.find((c) => c.id === cropClipId) ?? null) : null);
  /** How a clip is drawn: the one being cropped whole and unstraightened, so the box can show where the crop is. */
  const lookOf = (clip: Clip): Clip => (clip.id === cropClipId ? { ...clip, transform: { ...clip.transform, crop: FULL, straighten: 0 } } : clip);

  let canvas: HTMLCanvasElement;
  let v0: HTMLVideoElement;
  let v1: HTMLVideoElement;
  let img0: HTMLImageElement;
  let img1: HTMLImageElement;
  let boxW = $state(0);
  let boxH = $state(0);
  let error = $state('');
  let renderer: FrameRenderer | null = null;
  const overlays = new OverlayRasterizer();
  /** Bumped when the fonts arrive, so text drawn with a fallback font is drawn again. */
  let fontsReady = $state(0);
  let fontsWanted = false;

  const aspect = $derived(project.canvas.width / project.canvas.height);
  const fit = $derived(boxW / Math.max(1, boxH) > aspect ? { w: boxH * aspect, h: boxH } : { w: boxW, h: boxW / aspect });
  /** The drawing buffer: screen pixels, at most 2× (sharper is invisible on a phone and costs GPU time). */
  const buffer = $derived.by(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    return { w: Math.max(2, Math.round(fit.w * dpr)), h: Math.max(2, Math.round(fit.h * dpr)) };
  });

  $effect(() => {
    void lutLibrary.load();
    try {
      renderer = new FrameRenderer(canvas);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    // untrack: attach() reads the player's time; this effect must run once, not on every frame.
    const detach = untrack(() => player.attach({ videos: [v0, v1], images: [img0, img1] }));
    return () => {
      detach();
      renderer = null;
    };
  });

  function draw() {
    if (!renderer || fit.w <= 0 || fit.h <= 0) return;
    drawFrame();
    // Text and photos over whatever the frame shows (not while cropping: the picture is the clip's whole frame).
    renderer.drawOverlays(cropClipId ? [] : overlays.draws(project, player.time, renderer.canvas.width, renderer.canvas.height));
  }

  function drawFrame() {
    if (!renderer) return;
    renderer.resize(buffer.w, buffer.h);
    const frames = player.frames();
    const time = player.time / 1e6;
    let drew = false;
    for (const f of frames) {
      if (f.source) {
        renderer.draw(f.source, f.width, f.height, lookOf(f.clip), aspect, time, f.layer, f.turn);
        shown[f.layer.slot] = f.clip.id;
        lastSlot = f.layer.slot;
        drew = true;
        continue;
      }
      // No frame right now: the video is seeking (scrubbing, or a clip loading). Keep the last
      // frame of this clip, with its current look so edits still show, rather than black.
      if (shown[f.layer.slot] === f.clip.id && renderer.redraw(lookOf(f.clip), aspect, time, f.layer)) drew = true;
    }
    if (drew) return;
    // Nothing of the clips now (a cut to a clip still loading): the last picture shown stays,
    // black only when its clip is gone or nothing was shown yet.
    if (!player.hasClip() || !redrawLast()) renderer.clear();
  }

  /** The clip whose frame is in each of the renderer's two texture slots. */
  const shown: [string | null, string | null] = [null, null];
  let lastSlot: 0 | 1 = 0;

  function redrawLast(): boolean {
    for (const slot of [lastSlot, (1 - lastSlot) as 0 | 1]) {
      const clip = project.clips.find((c) => c.id === shown[slot]);
      if (clip && renderer!.redraw(lookOf(clip), aspect, player.time / 1e6, { slot })) return true;
    }
    return false;
  }

  $effect(() => {
    // Redraw on a new frame, an edit, a size change, or a change of the custom looks.
    void lutLibrary.list;
    if (renderer) renderer.luts = lutLibrary.map;
    void player.tick;
    void project;
    void fontsReady;
    void cropClipId;
    overlays.images = overlayImages.map;
    untrack(() => overlayImages.want(project));
    // The fonts (~240 kB) only once there is text to draw.
    if (!fontsWanted && project.overlays.some((o) => o.kind === 'text')) {
      fontsWanted = true;
      void loadFonts().then(() => fontsReady++);
    }
    void fit;
    draw();
  });
</script>

<div class="box" bind:clientWidth={boxW} bind:clientHeight={boxH}>
  <div class="frame" style:width="{fit.w}px" style:height="{fit.h}px">
    <canvas bind:this={canvas} style:width="{fit.w}px" style:height="{fit.h}px"></canvas>
    {#if cropClip}
      <CropHandles clip={cropClip} width={fit.w} height={fit.h} lock={cropLock} onchange={(crop, key) => oncrop(cropClip.id, crop, key)} ondone={oncropdone} />
    {:else}
    <OverlayHandles
      {project}
      time={player.time}
      selectedId={selectedOverlayId}
      rasterizer={overlays}
      width={fit.w}
      height={fit.h}
      bufferWidth={buffer.w}
      bufferHeight={buffer.h}
      version={fontsReady + overlayImages.map.size}
      onselect={onselectoverlay}
      {onchange}
      ontap={() => player.toggle()}
      onstart={() => player.pause()}
      {guides}
    />
    {/if}
  </div>
  {#if error}<p class="error">Preview unavailable: {error}</p>{/if}
</div>
<div class="sources" aria-hidden="true">
  <!-- svelte-ignore a11y_media_has_caption -->
  <video bind:this={v0}></video>
  <!-- svelte-ignore a11y_media_has_caption -->
  <video bind:this={v1}></video>
  <img bind:this={img0} alt="" />
  <img bind:this={img1} alt="" />
</div>

<style>
  .box {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    background: #000;
  }
  .frame {
    position: relative;
    flex: none;
  }
  canvas {
    display: block;
  }
  .error {
    position: absolute;
    color: var(--danger);
    padding: 16px;
    text-align: center;
  }
  .sources {
    position: fixed;
    left: 0;
    top: 0;
    width: 1px;
    height: 1px;
    opacity: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .sources video,
  .sources img {
    width: 1px;
    height: 1px;
  }
</style>
