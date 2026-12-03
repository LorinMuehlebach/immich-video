// Preview playback of the project.
//
// Videos play in two <video> elements (hardware decoding, cheap on phones), photos in two <img>
// elements; clips alternate between the two (even and odd clips). While one clip shows, the next
// loads in the other element, so cuts don't stall; in a transition both play at once. Each frame
// is drawn through the WebGL renderer with the clip's look (two layers in a transition).
//
// Sound goes through WebAudio (iOS ignores HTMLMediaElement.volume), with one GainNode per
// video element set from the same gain curve the export uses. Each soundtrack plays in an audio
// element of its own with its own GainNode, kept in step with the playhead.
import {
  clipGainAt,
  clipLength,
  dipColor,
  locate,
  offsetOf,
  projectDuration,
  soundtrackEnd,
  soundtrackGainAt,
  soundtrackTime,
  sourceAt,
  transitionAt,
  transitionLayers,
  type Clip, type Location, type Micros, type Project, type Rotation, type Soundtrack, SECOND } from '@immich-video/timeline';
import { videoRotationIgnored, type Layer } from '@immich-video/render';
import { playbackUrl, thumbnailUrl } from './api.ts';

export interface PlayerElements {
  videos: [HTMLVideoElement, HTMLVideoElement];
  images: [HTMLImageElement, HTMLImageElement];
}

/** A soundtrack's audio element, made when it first plays. */
interface MusicVoice {
  el: HTMLAudioElement;
  gain: GainNode | null;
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
  /**
   * For WebGL: how far the source still has to be turned (clockwise) to be upright, when the
   * browser uploads video pixels as stored (Firefox); `FrameRenderer.draw`'s `turn`. 2D canvas
   * drawing turns them itself.
   */
  turn: Rotation;
}

const END_SLACK: Micros = 20_000;
/** Seconds: closer than this to the target counts as there (well under a frame at 240 fps). */
const SEEK_EPSILON = 0.001;
/** Seconds a soundtrack may drift from the playhead while playing before it is put back. */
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
  /** The soundtracks' files (object URLs), or null while one isn't at hand. */
  #musicUrl: (st: Soundtrack) => string | null = () => null;
  /** Per soundtrack id. */
  #voices = new Map<string, MusicVoice>();
  /** WebGL gets videos without their rotation (Firefox); null until the probe answered. */
  #rotationIgnored: boolean | null = null;
  /** Each video's rotation by asset, read only when WebGL ignores it; null while reading. */
  #turns = new Map<string, Rotation | null>();

  constructor(project: () => Project) {
    this.#project = project;
    void videoRotationIgnored().then((ignored) => {
      this.#rotationIgnored = ignored;
      this.tick++;
    });
  }

  /** The turn WebGL still needs for `assetId`'s video (see Frame.turn); null while not known yet. */
  #turnOf(assetId: string): Rotation | null {
    if (this.#rotationIgnored === null) return null;
    if (!this.#rotationIgnored) return 0;
    if (!this.#turns.has(assetId)) {
      this.#turns.set(assetId, null);
      void import('@immich-video/media/rotation')
        .then(({ videoRotation }) => videoRotation(playbackUrl(assetId)))
        .catch(() => 0 as const)
        .then((r) => {
          this.#turns.set(assetId, r);
          this.tick++;
        });
    }
    return this.#turns.get(assetId) ?? null;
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
      for (const id of [...this.#voices.keys()]) this.#dropVoice(id);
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
        out.push({ source: ok ? img : null, width: img.naturalWidth, height: img.naturalHeight, clip: loc.clip, layer, turn: 0 });
      } else {
        const v = els.videos[slot];
        // Until the turn is known, no frame: drawn without it, a portrait video would be squeezed.
        const turn = this.#turnOf(loc.clip.assetId);
        const ok = turn !== null && v.readyState >= 2 && v.videoWidth > 0 && !v.seeking;
        out.push({ source: ok ? v : null, width: v.videoWidth, height: v.videoHeight, clip: loc.clip, layer, turn: turn ?? 0 });
      }
    });
    return out;
  }

  /** The picture of clip `clipId` now, when it shows at the playhead and has a frame. */
  frameOf(clipId: string): { source: HTMLVideoElement | HTMLImageElement; width: number; height: number } | null {
    const f = this.frames().find((f) => f.clip.id === clipId);
    return f?.source ? { source: f.source, width: f.width, height: f.height } : null;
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
  /** Where the soundtracks' files are: an object URL per soundtrack, null when its file isn't at hand. */
  setMusic(url: (st: Soundtrack) => string | null): void {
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
    this.#syncMusic(true, true);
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
    for (const voice of this.#voices.values()) voice.el.pause();
  }

  // --- internals ---

  /**
   * Puts every soundtrack where the playhead is: plays the ones under the playhead while the
   * project plays, keeps them within MUSIC_DRIFT (or exactly after a seek), and sets their gain.
   * With `unlock` (a Play tap), the others start and stop at once: iOS lets an element play
   * later without a tap only once it played in one.
   */
  #syncMusic(exact: boolean, unlock = false): void {
    if (!this.#els) return;
    const project = this.#project();
    const ctx = this.#audio;
    const live = new Set<string>();
    for (const st of project.soundtracks) {
      const url = this.#musicUrl(st);
      if (!url) continue;
      live.add(st.id);
      const voice = this.#voice(st.id);
      const m = voice.el;
      if (m.getAttribute('src') !== url) m.src = url;
      if (ctx && voice.gain) voice.gain.gain.setTargetAtTime(soundtrackGainAt(project, st, this.time), ctx.currentTime, 0.01);
      const inside = this.time >= st.start && this.time < soundtrackEnd(project, st);
      if (!inside) {
        if (unlock && m.paused) {
          m.muted = true;
          void m.play().then(
            () => {
              if (!this.#playsNow(st)) m.pause();
              m.muted = false;
            },
            () => (m.muted = false),
          );
        } else if (!m.paused) m.pause();
        continue;
      }
      const target = soundtrackTime(st, this.time) / SECOND;
      if (Math.abs(m.currentTime - target) > (exact ? 0.05 : MUSIC_DRIFT)) m.currentTime = target;
      if (this.playing && m.paused) void m.play().catch(() => {});
      else if (!this.playing && !m.paused) m.pause();
    }
    // Soundtracks removed, or whose file went away.
    for (const id of [...this.#voices.keys()]) if (!live.has(id)) this.#dropVoice(id);
  }

  #playsNow(st: Soundtrack): boolean {
    const project = this.#project();
    const now = project.soundtracks.find((s) => s.id === st.id);
    return this.playing && !!now && this.time >= now.start && this.time < soundtrackEnd(project, now);
  }

  #voice(id: string): MusicVoice {
    let voice = this.#voices.get(id);
    if (!voice) {
      const el = new Audio();
      el.preload = 'auto';
      voice = { el, gain: null };
      this.#voices.set(id, voice);
      if (this.#audio) this.#connect(voice, this.#audio);
    }
    return voice;
  }

  #connect(voice: MusicVoice, ctx: AudioContext): void {
    try {
      voice.gain = ctx.createGain();
      voice.gain.gain.value = 0;
      ctx.createMediaElementSource(voice.el).connect(voice.gain).connect(ctx.destination);
    } catch (e) {
      console.warn('immich-video: a soundtrack plays without volume control', e);
    }
  }

  #dropVoice(id: string): void {
    const voice = this.#voices.get(id);
    if (!voice) return;
    voice.el.pause();
    voice.el.removeAttribute('src');
    voice.el.load();
    voice.gain?.disconnect();
    this.#voices.delete(id);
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
        for (const voice of this.#voices.values()) this.#connect(voice, ctx);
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
