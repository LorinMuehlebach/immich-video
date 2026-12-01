<script lang="ts">
  // The preview: the project's canvas fitted into the available space, drawn by the WebGL renderer
  // from the player's current source. The <video>/<img> sources stay in the page (browsers stop
  // decoding detached or display:none media) but are invisible.
  import { FrameRenderer } from '@immich-video/render';
  import { untrack } from 'svelte';
  import type { Project } from '@immich-video/timeline';
  import type { Player } from '../player.svelte.ts';
  import { lutLibrary } from '../luts.svelte.ts';

  let { player, project }: { player: Player; project: Project } = $props();

  let canvas: HTMLCanvasElement;
  let v0: HTMLVideoElement;
  let v1: HTMLVideoElement;
  let img0: HTMLImageElement;
  let img1: HTMLImageElement;
  let boxW = $state(0);
  let boxH = $state(0);
  let error = $state('');
  let renderer: FrameRenderer | null = null;

  const aspect = $derived(project.canvas.width / project.canvas.height);
  const fit = $derived(boxW / Math.max(1, boxH) > aspect ? { w: boxH * aspect, h: boxH } : { w: boxW, h: boxW / aspect });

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
    // Screen pixels, at most 2× (sharper is invisible on a phone and costs GPU time).
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.resize(Math.max(2, Math.round(fit.w * dpr)), Math.max(2, Math.round(fit.h * dpr)));
    const frames = player.frames();
    const time = player.time / 1e6;
    let drew = false;
    for (const f of frames) {
      if (f.source) {
        renderer.draw(f.source, f.width, f.height, f.clip, aspect, time, f.layer, f.turn);
        shown[f.layer.slot] = f.clip.id;
        lastSlot = f.layer.slot;
        drew = true;
        continue;
      }
      // No frame right now: the video is seeking (scrubbing, or a clip loading). Keep the last
      // frame of this clip, with its current look so edits still show, rather than black.
      if (shown[f.layer.slot] === f.clip.id && renderer.redraw(f.clip, aspect, time, f.layer)) drew = true;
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
      if (clip && renderer!.redraw(clip, aspect, player.time / 1e6, { slot })) return true;
    }
    return false;
  }

  $effect(() => {
    // Redraw on a new frame, an edit, a size change, or a change of the custom looks.
    void lutLibrary.list;
    if (renderer) renderer.luts = lutLibrary.map;
    void player.tick;
    void project;
    void fit;
    draw();
  });
</script>

<div class="box" bind:clientWidth={boxW} bind:clientHeight={boxH}>
  <canvas bind:this={canvas} style:width="{fit.w}px" style:height="{fit.h}px" onclick={() => player.toggle()}></canvas>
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
