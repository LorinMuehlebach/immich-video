// Preview playback of the project.
//
// Videos play in two <video> elements (hardware decoding, cheap on phones): one shows the
// current clip while the other loads the next video clip, so cuts don't stall. Photos are
// <img> elements. Each frame is drawn through the WebGL renderer with the clip's look.
//
// Sound goes through WebAudio (iOS ignores HTMLMediaElement.volume), with one GainNode per
// video element set from the same gain curve the export uses.
import { gainAt, locate, projectDuration, type Clip, type Location, type Micros, type Project, SECOND } from '@immich-video/timeline';
import { playbackUrl, thumbnailUrl } from './api.ts';

export interface PlayerElements {
  videos: [HTMLVideoElement, HTMLVideoElement];
  image: HTMLImageElement;
}

/** What should be on screen now: the element and the clip whose look applies. */
export interface Frame {
  source: HTMLVideoElement | HTMLImageElement;
  width: number;
  height: number;
  clip: Clip;
}

const END_SLACK: Micros = 20_000;

export class Player {
  time = $state<Micros>(0);
  playing = $state(false);
  /** Bumped whenever the picture changed (new frame, seek, clip change): the preview redraws. */
  tick = $state(0);
  #project: () => Project;
  #els: PlayerElements | null = null;
  #active = 0;
  #loc: Location | null = null;
  #raf = 0;
  #lastWall = 0;
  #audio: AudioContext | null = null;
  #gains: GainNode[] = [];

  constructor(project: () => Project) {
    this.#project = project;
  }

  get duration(): Micros {
    return projectDuration(this.#project());
  }

  attach(els: PlayerElements): () => void {
    this.#els = els;
    const redraw = () => this.tick++;
    for (const v of els.videos) {
      v.playsInline = true;
      v.preload = 'auto';
      v.crossOrigin = 'use-credentials';
      v.addEventListener('seeked', redraw);
      v.addEventListener('loadeddata', redraw);
    }
    els.image.addEventListener('load', redraw);
    this.seek(this.time);
    return () => {
      this.pause();
      for (const v of els.videos) {
        v.removeEventListener('seeked', redraw);
        v.removeEventListener('loadeddata', redraw);
        v.removeAttribute('src');
        v.load();
      }
      els.image.removeEventListener('load', redraw);
      void this.#audio?.close();
      this.#els = null;
    };
  }

  /** The source and clip to draw now, or null between clips / while nothing is loaded. */
  frame(): Frame | null {
    const loc = this.#loc;
    const els = this.#els;
    if (!loc || !els) return null;
    if (loc.clip.kind === 'image') {
      const img = els.image;
      return img.complete && img.naturalWidth ? { source: img, width: img.naturalWidth, height: img.naturalHeight, clip: loc.clip } : null;
    }
    const v = els.videos[this.#active]!;
    return v.readyState >= 2 && v.videoWidth ? { source: v, width: v.videoWidth, height: v.videoHeight, clip: loc.clip } : null;
  }

  /** Jumps to timeline time `t` (clamped). Keeps playing if playing. */
  seek(t: Micros): void {
    const end = this.duration;
    this.time = Math.max(0, Math.min(t, end));
    this.#show(Math.min(this.time, Math.max(0, end - 1)), true);
    this.tick++;
  }

  /** Call after the project changed (edit, undo): re-shows the current time. */
  refresh(): void {
    this.seek(this.time);
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  play(): void {
    if (this.playing || !this.#els) return;
    if (this.time >= this.duration - END_SLACK) this.seek(0);
    this.#ensureAudio();
    this.playing = true;
    this.#startCurrent();
    this.#lastWall = performance.now();
    const loop = (now: number) => {
      if (!this.playing) return;
      this.#step(now);
      this.#raf = requestAnimationFrame(loop);
    };
    this.#raf = requestAnimationFrame(loop);
  }

  pause(): void {
    this.playing = false;
    cancelAnimationFrame(this.#raf);
    for (const v of this.#els?.videos ?? []) v.pause();
  }

  // --- internals ---

  /** Shows the clip at `t`: loads its source, seeks it, and preloads the next video clip. */
  #show(t: Micros, exact: boolean): void {
    const els = this.#els;
    const project = this.#project();
    const loc = locate(project, t);
    this.#loc = loc;
    if (!els || !loc) return;
    const { clip, sourceTime } = loc;
    if (clip.kind === 'image') {
      const src = thumbnailUrl(clip.assetId, 'preview');
      if (els.image.getAttribute('src') !== src) els.image.src = src;
      for (const v of els.videos) v.pause();
    } else {
      const url = playbackUrl(clip.assetId);
      // Use the element that already has this video (the preloaded one after a cut).
      const other = 1 - this.#active;
      if (els.videos[this.#active]!.getAttribute('src') !== url && els.videos[other]!.getAttribute('src') === url) {
        els.videos[this.#active]!.pause();
        this.#active = other;
      }
      const v = els.videos[this.#active]!;
      if (v.getAttribute('src') !== url) v.src = url;
      const target = sourceTime / SECOND;
      if (exact || Math.abs(v.currentTime - target) > 0.25) v.currentTime = target;
    }
    this.#preloadNext(project, loc);
    this.#applyGain();
  }

  #preloadNext(project: Project, loc: Location): void {
    const els = this.#els!;
    const next = project.clips.slice(loc.index + 1).find((c) => c.kind === 'video');
    if (!next) return;
    const url = playbackUrl(next.assetId);
    const current = loc.clip.kind === 'video' ? playbackUrl(loc.clip.assetId) : null;
    if (url === current) return; // same asset: the active element continues
    const spare = els.videos[1 - this.#active]!;
    if (spare.getAttribute('src') !== url) spare.src = url;
    const at = next.in / SECOND;
    if (Math.abs(spare.currentTime - at) > 0.05) spare.currentTime = at;
  }

  #startCurrent(): void {
    const els = this.#els;
    if (!els || !this.#loc) return;
    if (this.#loc.clip.kind === 'video') void els.videos[this.#active]!.play().catch(() => this.pause());
  }

  #step(now: number): void {
    const loc = this.#loc;
    const wall = (now - this.#lastWall) * 1000;
    this.#lastWall = now;
    if (!loc) {
      this.pause();
      return;
    }
    const end = loc.start + (loc.clip.out - loc.clip.in);
    let t: Micros;
    if (loc.clip.kind === 'video') {
      const v = this.#els!.videos[this.#active]!;
      t = loc.start + (v.currentTime * SECOND - loc.clip.in);
      if (v.ended) t = end;
    } else {
      t = this.time + wall;
    }
    if (t >= end - END_SLACK) {
      // Cut to the next clip.
      if (end >= this.duration) {
        this.time = this.duration;
        this.pause();
        return;
      }
      this.time = end;
      this.#show(end, true);
      this.#startCurrent();
    } else {
      this.time = Math.max(loc.start, t);
      this.#loc = { ...loc, offset: this.time - loc.start, sourceTime: loc.clip.in + (this.time - loc.start) };
      this.#applyGain();
    }
    this.tick++;
  }

  /** WebAudio graph, created on the first Play tap (iOS only allows it in a user gesture). */
  #ensureAudio(): void {
    const els = this.#els;
    if (!els) return;
    if (!this.#audio) {
      try {
        const ctx = new AudioContext({ latencyHint: 'playback' });
        this.#gains = els.videos.map((v) => {
          const gain = ctx.createGain();
          ctx.createMediaElementSource(v).connect(gain).connect(ctx.destination);
          return gain;
        });
        this.#audio = ctx;
      } catch (e) {
        console.warn('immich-video: no WebAudio, preview plays at full volume', e);
        return;
      }
    }
    if (this.#audio.state === 'suspended') void this.#audio.resume();
  }

  #applyGain(): void {
    const ctx = this.#audio;
    if (!ctx || !this.#loc) return;
    const gain = this.#loc.clip.kind === 'video' ? gainAt(this.#loc.clip, this.#loc.offset) : 0;
    this.#gains.forEach((g, i) => g.gain.setTargetAtTime(i === this.#active ? gain : 0, ctx.currentTime, 0.01));
  }
}
