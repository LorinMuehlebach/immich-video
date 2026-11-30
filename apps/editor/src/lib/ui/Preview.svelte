<script lang="ts">
  // The preview: the project's canvas fitted into the available space, drawn by the WebGL renderer
  // from the player's current source. The <video>/<img> sources stay in the page (browsers stop
  // decoding detached or display:none media) but are invisible.
  import { FrameRenderer } from '@immich-video/render';
  import { untrack } from 'svelte';
  import type { Project } from '@immich-video/timeline';
  import type { Player } from '../player.svelte.ts';

  let { player, project }: { player: Player; project: Project } = $props();

  let canvas: HTMLCanvasElement;
  let v0: HTMLVideoElement;
  let v1: HTMLVideoElement;
  let img: HTMLImageElement;
  let music: HTMLAudioElement;
  let boxW = $state(0);
  let boxH = $state(0);
  let error = $state('');
  let renderer: FrameRenderer | null = null;

  const aspect = $derived(project.canvas.width / project.canvas.height);
  const fit = $derived(boxW / Math.max(1, boxH) > aspect ? { w: boxH * aspect, h: boxH } : { w: boxW, h: boxW / aspect });

  $effect(() => {
    try {
      renderer = new FrameRenderer(canvas);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    // untrack: attach() reads the player's time; this effect must run once, not on every frame.
    const detach = untrack(() => player.attach({ videos: [v0, v1], image: img, music }));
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
    const f = player.frame();
    if (f) {
      renderer.draw(f.source, f.width, f.height, f.clip, aspect, player.time / 1e6);
      shownClipId = f.clip.id;
      return;
    }
    // No frame right now: the video is seeking (scrubbing, or the start of a clip loading).
    // Keep the last frame, with its clip's current look so edits still show, rather than black.
    // Black only when that clip is gone or nothing was shown yet.
    const shown = project.clips.find((c) => c.id === shownClipId);
    if (!shown || !player.hasClip() || !renderer.redraw(shown, aspect, player.time / 1e6)) renderer.clear();
  }

  /** The clip the frame in the renderer's texture belongs to. */
  let shownClipId: string | null = null;

  $effect(() => {
    // Redraw on a new frame, an edit, or a size change.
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
  <img bind:this={img} alt="" />
  <audio bind:this={music}></audio>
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
