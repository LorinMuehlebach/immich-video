// Preview playback of the project.
//
// Videos play in two <video> elements (hardware decoding, cheap on phones), photos in two <img>
// elements; clips alternate between the two (even and odd clips). While one clip shows, the next
// loads in the other element, so cuts don't stall; in a transition both play at once. Each frame
// is drawn through the WebGL renderer with the clip's look (two layers in a transition).
//
// Sound goes through WebAudio (iOS ignores HTMLMediaElement.volume), with one GainNode per
// video element set from the same gain curve the export uses. The soundtrack plays in an <audio>
// element with its own GainNode, kept in step with the playhead.
import {
  clipGainAt,
  clipLength,
  dipColor,
  locate,
  offsetOf,
  projectDuration,
  soundtrackGainAt,
  soundtrackLength,
  soundtrackTime,
  sourceAt,
  transitionAt,
  transitionLayers,
  type Clip, type Location, type Micros, type Project, SECOND } from '@immich-video/timeline';
import type { Layer } from '@immich-video/render';
import { playbackUrl, thumbnailUrl } from './api.ts';

export interface PlayerElements {
  videos: [HTMLVideoElement, HTMLVideoElement];
  images: [HTMLImageElement, HTMLImageElement];
  music: HTMLAudioElement;
}

/**
 * One picture to draw now, in order (two in a transition). `source` is null while its element
 * has no frame (seeking, loading): the preview then redraws what it last drew for the clip.
 */
export interface Frame {
  source: HTMLVideoElement | HTMLImageElement | null;
  width: number;
  height: number;
  clip: Clip;
  layer: Layer & { slot: 0 | 1 };
}

const END_SLACK: Micros = 20_000;
/** Seconds: closer than this to the target counts as there (well under a frame at 240 fps). */
const SEEK_EPSILON = 0.001;
/** Seconds the soundtrack may drift from the playhead while playing before it is put back. */
const MUSIC_DRIFT = 0.2;

/** Clips alternate between the two elements of each kind, so the two of a transition never share one. */
const slotOf = (index: number): 0 | 1 => (index % 2) as 0 | 1;

export class Player {
  time = $state<Micros>(0);
  playing = $state(false);
  /** Bumped whenever the picture changed (new frame, seek, clip change): the preview redraws. */
  tick = $state(0);
  #project: () => Project;
  #els: PlayerElements | null = null;
  /** The clips showing now: one, or the two of a transition (outgoing first). */
  #visible: Location[] = [];
  #raf = 0;
  #lastWall = 0;
  #audio: AudioContext | null = null;
  #gains: GainNode[] = [];
  /** Per video element: where to seek once its current seek finished (scrubbing outruns seeks). */
  #pendingSeek: (number | null)[] = [null, null];
  #musicUrl: string | null = null;
  #musicGain: GainNode | null = null;

  constructor(project: () => Project) {
    this.#project = project;
  }

  get duration(): Micros {
    return projectDuration(this.#project());
  }

  attach(els: PlayerElements): () => void {
    this.#els = els;
    const redraw = () => this.tick++;
    const seeked = (e: Event) => {
      const i = els.videos.indexOf(e.target as HTMLVideoElement);
      const next = this.#pendingSeek[i];
      this.#pendingSeek[i] = null;
      if (next != null && Math.abs(els.videos[i]!.currentTime - next) > SEEK_EPSILON) els.videos[i]!.currentTime = next;
      this.tick++;
    };
    for (const v of els.videos) {
      v.playsInline = true;
      v.preload = 'auto';
      v.crossOrigin = 'use-credentials';
      v.addEventListener('seeked', seeked);
      v.addEventListener('loadeddata', redraw);
    }
    for (const img of els.images) img.addEventListener('load', redraw);
    els.music.preload = 'auto';
    this.seek(this.time);
    return () => {
      this.pause();
      for (const v of els.videos) {
        v.removeEventListener('seeked', seeked);
        v.removeEventListener('loadeddata', redraw);
        v.removeAttribute('src');
        v.load();
      }
      for (const img of els.images) img.removeEventListener('load', redraw);
      els.music.pause();
      els.music.removeAttribute('src');
      els.music.load();
      void this.#audio?.close();
      this.#els = null;
    };
  }

  /** There is a clip at the playhead (false only before anything loaded or with no clips). */
  hasClip(): boolean {
    return this.#visible.length > 0;
  }

  /** What to draw now, in order: one clip, or the two of a transition with how each shows. */
  frames(): Frame[] {
    const els = this.#els;
    if (!els || !this.#visible.length) return [];
    const project = this.#project();
    const tr = this.#visible.length === 2 ? transitionAt(project, this.time) : null;
    const how = tr ? transitionLayers(tr.kind, tr.progress) : null;
    const color = tr ? dipColor(tr.kind) : ([0, 0, 0] as [number, number, number]);
    const out: Frame[] = [];
    this.#visible.forEach((loc, n) => {
      const look = how ? (n === 0 ? how.from : how.to) : { alpha: 1, dip: 0 };
      if (!look) return;
      const slot = slotOf(loc.index);
      const layer = { slot, alpha: look.alpha, dip: look.dip, dipColor: color };
      if (loc.clip.kind === 'image') {
        const img = els.images[slot];
        const ok = img.complete && img.naturalWidth > 0 && img.getAttribute('src') === thumbnailUrl(loc.clip.assetId, 'preview');
        out.push({ source: ok ? img : null, width: img.naturalWidth, height: img.naturalHeight, clip: loc.clip, layer });
      } else {
        const v = els.videos[slot];
        const ok = v.readyState >= 2 && v.videoWidth > 0 && !v.seeking;
        out.push({ source: ok ? v : null, width: v.videoWidth, height: v.videoHeight, clip: loc.clip, layer });
      }
    });
    return out;
  }

  /** Jumps to timeline time `t` (clamped). Keeps playing if playing. */
  seek(t: Micros): void {
    const end = this.duration;
    this.time = Math.max(0, Math.min(t, end));
    this.#show(Math.min(this.time, Math.max(0, end - 1)), true);
    if (this.playing) this.#playVisible();
    this.#syncMusic(true);
    this.tick++;
  }
  /** The soundtrack's audio file (an object URL), or null when the project's isn't at hand. */
  setMusic(url: string | null): void {
    if (url === this.#musicUrl) return;
    this.#musicUrl = url;
    this.#syncMusic(true);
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
    this.#playVisible();
    this.#syncMusic(true);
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
    this.#els?.music.pause();
  }

  // --- internals ---

  /**
   * Puts the soundtrack where the playhead is: plays it while the project plays and the song
   * lasts, keeps it within MUSIC_DRIFT (or exactly after a seek), and sets its gain.
   */
  #syncMusic(exact: boolean): void {
    const m = this.#els?.music;
    if (!m) return;
    const project = this.#project();
    const st = project.soundtrack;
    if (!st || !this.#musicUrl) {
      if (!m.paused) m.pause();
      return;
    }
    if (m.getAttribute('src') !== this.#musicUrl) m.src = this.#musicUrl;
    const ctx = this.#audio;
    if (ctx && this.#musicGain) this.#musicGain.gain.setTargetAtTime(soundtrackGainAt(project, this.time), ctx.currentTime, 0.01);
    if (this.time >= soundtrackLength(project)) {
      if (!m.paused) m.pause();
      return;
    }
    const target = soundtrackTime(st, this.time) / SECOND;
    if (Math.abs(m.currentTime - target) > (exact ? 0.05 : MUSIC_DRIFT)) m.currentTime = target;
    if (this.playing && m.paused) void m.play().catch(() => {});
    else if (!this.playing && !m.paused) m.pause();
  }

  /** The clips at `t`: the two of a transition, or the one there. */
  #locate(project: Project, t: Micros): Location[] {
    const tr = transitionAt(project, t);
    if (tr) return [tr.from, tr.to];
    const loc = locate(project, t);
    return loc ? [loc] : [];
  }

  /** Shows the clips at `t`: loads their sources, seeks them, and preloads the next clip. */
  #show(t: Micros, exact: boolean): void {
    const els = this.#els;
    const project = this.#project();
    this.#visible = this.#locate(project, t);
    if (!els || !this.#visible.length) return;
    const used = new Set(this.#visible.filter((l) => l.clip.kind === 'video').map((l) => slotOf(l.index)));
    for (const loc of this.#visible) this.#load(loc.clip, slotOf(loc.index), loc.sourceTime, exact);
    // Video elements no clip uses now stop (their clip ended, or a photo shows).
    for (const i of [0, 1] as const) if (!used.has(i)) els.videos[i].pause();
    // The next clip loads in the element the clip before it used, once that is free.
    const last = this.#visible[this.#visible.length - 1]!;
    const next = project.clips[last.index + 1];
    if (next && this.#visible.length === 1) this.#load(next, slotOf(last.index + 1), next.in, false);
    this.#applyGain();
  }

  /** Puts `clip`'s source in element `slot`, at `sourceTime`. */
  #load(clip: Clip, slot: 0 | 1, sourceTime: Micros, exact: boolean): void {
    const els = this.#els!;
    if (clip.kind === 'image') {
      const src = thumbnailUrl(clip.assetId, 'preview');
      if (els.images[slot].getAttribute('src') !== src) els.images[slot].src = src;
      return;
    }
    const v = els.videos[slot];
    const url = playbackUrl(clip.assetId);
    if (v.getAttribute('src') !== url) v.src = url;
    setRate(v, clip.speed);
    const target = sourceTime / SECOND;
    // Only seek when the picture would change: an edit that keeps the playhead's frame (a
    // colour change, say) must not make the element seek and drop its frame.
    if (Math.abs(v.currentTime - target) > (exact ? SEEK_EPSILON : 0.25)) this.#seekTo(slot, target);
  }

  /** Seeks video `i`, or, while it is still seeking, queues the target for when it's done. */
  #seekTo(i: number, target: number): void {
    const v = this.#els!.videos[i]!;
    if (v.seeking) this.#pendingSeek[i] = target;
    else {
      this.#pendingSeek[i] = null;
      v.currentTime = target;
    }
  }

  #playVisible(): void {
    const els = this.#els;
    if (!els) return;
    for (const loc of this.#visible) {
      const v = els.videos[slotOf(loc.index)];
      if (loc.clip.kind === 'video' && v.paused) void v.play().catch(() => this.pause());
    }
  }

  #step(now: number): void {
    const wall = (now - this.#lastWall) * 1000;
    this.#lastWall = now;
    const project = this.#project();
    const visible = this.#visible;
    if (!visible.length) {
      this.pause();
      return;
    }
    // The clock: the first video showing (its element plays at the clip's speed), else the wall.
    const lead = visible.find((l) => l.clip.kind === 'video');
    let t: Micros;
    if (lead) {
      const v = this.#els!.videos[slotOf(lead.index)];
      const end = lead.start + clipLength(lead.clip);
      t = v.ended ? end : lead.start + offsetOf(lead.clip, v.currentTime * SECOND);
      if (t >= end - END_SLACK) t = end;
    } else {
      t = this.time + wall;
    }
    t = Math.max(this.time, t);
    if (t >= this.duration - END_SLACK) {
      this.time = this.duration;
      this.pause();
      this.tick++;
      return;
    }
    this.time = t;
    const now_ = this.#locate(project, t);
    const same = now_.length === visible.length && now_.every((l, i) => l.index === visible[i]!.index);
    if (same) {
      this.#visible = now_;
      this.#applyGain();
    } else {
      // A cut, or a transition starting or ending.
      this.#show(t, true);
      this.#playVisible();
    }
    this.#syncMusic(false);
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
        this.#musicGain = ctx.createGain();
        ctx.createMediaElementSource(els.music).connect(this.#musicGain).connect(ctx.destination);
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
    if (!ctx) return;
    const project = this.#project();
    const gains = [0, 0];
    for (const loc of this.#visible) if (loc.clip.kind === 'video') gains[slotOf(loc.index)] = clipGainAt(project, loc.index, loc.offset);
    this.#gains.forEach((g, i) => g.gain.setTargetAtTime(gains[i]!, ctx.currentTime, 0.01));
  }
}

/** Plays `v` at a clip's speed, keeping the pitch of its sound (no chipmunk voices). */
function setRate(v: HTMLVideoElement, speed: number): void {
  v.preservesPitch = true;
  if (v.playbackRate !== speed) v.playbackRate = speed;
  if (v.defaultPlaybackRate !== speed) v.defaultPlaybackRate = speed;
}
