<script lang="ts">
  // The timeline, built for thumbs:
  // - the playhead stays in the centre; swiping the strip under it scrubs (native scrolling, so
  //   it has momentum on phones), and so does dragging it with the mouse;
  // - two fingers pinch to zoom (Ctrl/⌘ + wheel on desktop);
  // - tap a clip to select it; drag the selected clip's handles to trim it (they snap to the frame
  //   under the playhead, and the end to songs' and texts' ends);
  // - press and hold a clip, then drag it sideways to move it before or after the others;
  // - tap the button on a cut to pick a transition into the next clip;
  // - above the clips, the texts and photos over the video on their own lanes: tap one to select
  //   it (the Text tab), drag the selected one to move it, drag its ends to trim it (both snap);
  // - under the clips, each clip's own sound (its volume and fades), then the music lanes: tap a
  //   song to select it, drag the selected one to move it (it snaps to cuts, the playhead and other
  //   songs), drag its ends to trim it;
  // - the knobs in the top corners of the selected clip's sound or song are its fades: drag one in
  //   to add a fade, back to the corner to remove it, or double-tap it to switch it on or off.
  import {
    clipGainAt,
    clipSpans,
    sourceAt,
    waveAmplitudes,
    wavePath,
    cutPoints,
    DEFAULT_FADE,
    overlayLanes,
    soundtrackEnd,
    soundtrackGainAt,
    soundtrackLanes,
    soundtrackLength,
    snapTime,
    soundtrackFileKey,
    type Soundtrack,
    DEFAULT_TRANSITION,
    formatTime,
    MAX_TRANSITION,
    MIN_TRANSITION,
    overlapAfter,
    projectDuration,
    reorderIndex,
    trimTargets,
    filmTiles,
    type Clip,
    type Edge,
    type Micros,
    type Overlay,
    type Project,
    type Transition,
    type TransitionKind,
    SECOND,
  } from '@immich-video/timeline';
  import {
    mdiAlertOutline,
    mdiContentCut,
    mdiFormatText,
    mdiGradientHorizontal,
    mdiImageOutline,
    mdiMusicNotePlus,
    mdiPlus,
    mdiSquare,
    mdiSquareOutline,
    mdiTextBoxPlusOutline,
  } from '@mdi/js';
  import { thumbnailUrl } from '../api.ts';
  import { PEAKS_PER_SECOND } from '../music.svelte.ts';
  import { filmstrip } from '../filmstrip.svelte.ts';
  import { clipPeaks, CLIP_PEAKS_PER_SECOND } from '../clip-peaks.svelte.ts';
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
    selectedSoundId,
    peaks,
    hasFile,
    onselectsound,
    onselectclipsound,
    onsoundmove,
    onsoundtrim,
    onsoundfade,
    onclipfade,
    onaddmusic,
    selectedOverlayId,
    onselectoverlay,
    onoverlaymove,
    onoverlaytrim,
    onaddtext,
    onmoveclip,
    missing = new Set(),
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
    /** The selected soundtrack (the clip isn't shown selected then). */
    selectedSoundId: string | null;
    /** Waveforms of the soundtracks' files, by soundtrackFileKey. */
    peaks: Record<string, Float32Array>;
    /** The soundtrack's file is on this device. */
    hasFile: (st: Soundtrack) => boolean;
    onselectsound: (id: string) => void;
    /** A clip's sound was tapped. */
    onselectclipsound: (id: string) => void;
    /** A soundtrack was dragged to start at `start`. */
    onsoundmove: (id: string, start: Micros) => void;
    /** A soundtrack's edge was dragged to timeline time `t`. */
    onsoundtrim: (id: string, edge: Edge, t: Micros) => void;
    onsoundfade: (id: string, which: Fade, length: Micros) => void;
    onclipfade: (id: string, which: Fade, length: Micros) => void;
    onaddmusic: () => void;
    /** The selected overlay (the clip isn't shown selected then); null when the Text tab isn't open. */
    selectedOverlayId: string | null;
    onselectoverlay: (id: string) => void;
    /** An overlay was dragged to start at `start`. */
    onoverlaymove: (id: string, start: Micros) => void;
    /** An overlay's edge was dragged to timeline time `t`. */
    onoverlaytrim: (id: string, edge: Edge, t: Micros) => void;
    onaddtext: () => void;
    /** A clip was dragged to position `toIndex` (moveClip's). */
    onmoveclip: (id: string, toIndex: number) => void;
    /** Assets gone from Immich: their clips are marked. */
    missing?: ReadonlySet<string>;
  } = $props();

  type Fade = 'fadeIn' | 'fadeOut';

  const HEIGHT = 64;
  /** The overlay lanes, under the ruler; lane 0 is the lowest, right above the clips. */
  const OVERLAY_TOP = 24;
  const OVERLAY_H = 26;
  const OVERLAY_GAP = 3;
  /** The clips' own sound, under them. */
  const SOUND_H = 24;
  const LANE_H = 36;
  const LANE_GAP = 4;
  /** Pixels within which a dragged song snaps. */
  const SNAP_PX = 8;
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

  // Lanes for the songs; each keeps its lane while another is dragged over it.
  let laneMemory = new Map<string, number>();
  let movingSound: string | null = null;
  const lanes = $derived.by(() => {
    const l = soundtrackLanes(project.soundtracks, laneMemory, movingSound);
    laneMemory = l;
    return l;
  });
  const laneCount = $derived(project.soundtracks.length ? Math.max(...lanes.values()) + 1 : 1);

  // Lanes for the overlays, the same way.
  let overlayLaneMemory = new Map<string, number>();
  let movingOverlay: string | null = null;
  const overlayLaneOf = $derived.by(() => {
    const l = overlayLanes(project.overlays, overlayLaneMemory, movingOverlay);
    overlayLaneMemory = l;
    return l;
  });
  const overlayLaneCount = $derived(project.overlays.length ? Math.max(...overlayLaneOf.values()) + 1 : 1);
  const overlayTop = (lane: number) => OVERLAY_TOP + (overlayLaneCount - 1 - lane) * (OVERLAY_H + OVERLAY_GAP);

  const CLIP_TOP = $derived(OVERLAY_TOP + overlayLaneCount * (OVERLAY_H + OVERLAY_GAP) + 2);
  const SOUND_TOP = $derived(CLIP_TOP + HEIGHT + 4);
  /** The music lanes, under that. */
  const MUSIC_TOP = $derived(SOUND_TOP + SOUND_H + 6);
  const trackHeight = $derived(MUSIC_TOP + laneCount * (LANE_H + LANE_GAP) + 4);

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
    if (reorder) {
      e.preventDefault(); // the finger moves the clip, not the timeline
      return;
    }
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

  let trim: { id: string; edge: Edge; startX: number; edgeTime: Micros; speed: number; pointerId: number; targets: Micros[]; snapped: boolean } | null = null;
  /** While a trimmed end sits on a song's or text's end (or the playhead): that timeline time. */
  let trimSnap = $state<Micros | null>(null);

  /** Songs' and overlays' ends: fixed on the timeline while clips are trimmed. */
  function marks(): Micros[] {
    const out: Micros[] = [];
    for (const st of project.soundtracks) out.push(st.start, st.start + soundtrackLength(st));
    for (const o of project.overlays) out.push(o.start, o.end);
    return out;
  }

  function onHandleDown(e: PointerEvent, clip: Clip, edge: Edge) {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    // The playhead as it is now: the trim moves it to the edge being dragged.
    const targets = trimTargets(project, clip.id, edge, time, [...marks(), time]);
    trim = { id: clip.id, edge, startX: e.clientX, edgeTime: edge === 'start' ? clip.in : clip.out, speed: clip.speed, pointerId: e.pointerId, targets, snapped: false };
  }

  function onHandleMove(e: PointerEvent) {
    if (!trim || e.pointerId !== trim.pointerId) return;
    // Pixels are timeline time; the clip's speed turns that into time in its source.
    const raw = trim.edgeTime + ((e.clientX - trim.startX) / px) * trim.speed;
    const at = snapTime(raw, trim.targets, (SNAP_PX / px) * trim.speed);
    const snapped = at !== raw;
    if (snapped && !trim.snapped) navigator.vibrate?.(10);
    trim.snapped = snapped;
    ontrim(trim.id, trim.edge, at);
    // Where the end now is on the timeline (its start stays put); a video's start has no line.
    const i = project.clips.findIndex((c) => c.id === trim!.id);
    const clip = project.clips[i];
    trimSnap = snapped && clip && (trim.edge === 'end' || clip.kind === 'image') ? spans[i]!.start + Math.round((clip.out - clip.in) / clip.speed) : null;
  }

  function onHandleUp(e: PointerEvent) {
    if (!trim || e.pointerId !== trim.pointerId) return;
    trim = null;
    trimSnap = null;
    ontrimend();
  }

  // --- filmstrip: frames along each video clip ---

  /** A tile's length on the timeline: one frame of the clip at the strip's height. */
  function tileLength(clip: Clip): Micros {
    const turned = clip.transform.rotate === 90 || clip.transform.rotate === 270;
    const aspect = turned ? clip.source.height / clip.source.width : clip.source.width / clip.source.height;
    const tilePx = Math.min(160, Math.max(36, HEIGHT * (aspect > 0 ? aspect : 16 / 9)));
    return Math.max(1, Math.round(tilePx / px));
  }

  /** The part of the timeline worth tiles: the view and half of it on each side, moving in half-view steps. */
  const viewStep = $derived(viewW > 0 && px > 0 ? Math.floor((time * px) / (viewW / 2)) : 0);
  const tileRange = $derived.by(() => {
    const half = viewW / 2 / Math.max(px, 1e-12);
    const centre = (viewStep * viewW) / 2 / Math.max(px, 1e-12);
    return { from: centre - 3 * half, to: centre + 4 * half };
  });
  const tiles = $derived(
    pxPerS > 0 ? project.clips.map((c, i) => (c.kind === 'video' ? filmTiles(project, i, tileLength(c), tileRange.from, tileRange.to) : [])) : [],
  );

  $effect(() => {
    filmstrip.paused = playing;
    clipPeaks.paused = playing;
  });

  // The clips' sound: each video's peaks, read once (clip-peaks.svelte.ts).
  $effect(() => {
    clipPeaks.want(project.clips.filter((c) => c.kind === 'video' && !missing.has(c.assetId)).map((c) => c.assetId));
  });

  // Ask for the frames in range (the latest asked are decoded first).
  $effect(() => {
    const wanted: { assetId: string; t: Micros }[] = [];
    tiles.forEach((list, i) => {
      const clip = project.clips[i];
      if (!clip || missing.has(clip.assetId)) return;
      for (const t of list) wanted.push({ assetId: clip.assetId, t: t.source });
    });
    filmstrip.view(wanted);
  });

  // --- reorder: press and hold a clip, then drag it ---

  /** How long a press must last before the clip lifts (a finger, the mouse). */
  const HOLD_MS = { touch: 450, mouse: 300 };
  /** Moving further than this before then is a swipe or a scrub, not a hold. */
  const HOLD_SLOP = 8;
  /** Within this of the timeline's edge, a lifted clip scrolls the timeline. */
  const EDGE_PX = 48;

  let track: HTMLDivElement;
  let press: { id: string; pointerId: number; x: number; y: number; el: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;
  /** A lifted clip: the pointer's viewport x, where it is on the track, where the clip would go. */
  let reorder = $state<{ id: string; pointerId: number; x: number; left: number; to: number } | null>(null);
  let edgeFrame = 0;

  /** Timeline time under viewport x. */
  const timeAtX = (x: number): Micros => (x - track.getBoundingClientRect().left - pad) / px;

  function onClipDown(e: PointerEvent, clip: Clip) {
    if (project.clips.length < 2 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    cancelPress();
    const el = e.currentTarget as HTMLElement;
    const ms = e.pointerType === 'mouse' ? HOLD_MS.mouse : HOLD_MS.touch;
    press = { id: clip.id, pointerId: e.pointerId, x: e.clientX, y: e.clientY, el, timer: setTimeout(lift, ms) };
  }

  function lift() {
    const p = press;
    press = null;
    if (!p) return;
    try {
      p.el.setPointerCapture(p.pointerId);
    } catch {
      return; // the pointer is gone
    }
    drag = null; // a mouse hold isn't a scrub
    menu = null;
    navigator.vibrate?.(15);
    reorder = { id: p.id, pointerId: p.pointerId, x: p.x, left: 0, to: 0 };
    follow();
    edgeFrame = requestAnimationFrame(edgeScroll);
  }

  function cancelPress() {
    if (press) clearTimeout(press.timer);
    press = null;
  }

  function onClipMove(e: PointerEvent) {
    if (press && e.pointerId === press.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > HOLD_SLOP) cancelPress();
    if (!reorder || e.pointerId !== reorder.pointerId) return;
    e.preventDefault();
    reorder.x = e.clientX;
    follow();
  }

  function onClipUp(e: PointerEvent) {
    if (press && e.pointerId === press.pointerId) cancelPress();
    const r = reorder;
    if (!r || e.pointerId !== r.pointerId) return;
    reorder = null;
    cancelAnimationFrame(edgeFrame);
    if (e.type === 'pointerup') onmoveclip(r.id, r.to);
    // The click that ends the drag doesn't select the clip under it.
    const swallow = (c: MouseEvent) => c.stopPropagation();
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
  }

  /** Puts the lifted clip under the pointer and works out where it would go. */
  function follow() {
    if (!reorder) return;
    reorder.left = reorder.x - track.getBoundingClientRect().left;
    reorder.to = reorderIndex(project, reorder.id, timeAtX(reorder.x));
  }

  /** While a clip is lifted near an edge of the timeline, scroll that way (faster nearer the edge). */
  function edgeScroll() {
    if (!reorder) return;
    const box = scroller.getBoundingClientRect();
    const into = reorder.x < box.left + EDGE_PX ? reorder.x - box.left - EDGE_PX : reorder.x > box.right - EDGE_PX ? reorder.x - box.right + EDGE_PX : 0;
    if (into !== 0) {
      startUserScroll();
      scroller.scrollLeft += Math.max(-EDGE_PX, Math.min(EDGE_PX, into)) / 3;
      follow();
      releaseSoon();
    }
    edgeFrame = requestAnimationFrame(edgeScroll);
  }

  /** Where the lifted clip would go: the cut before the `to`-th of the other clips, or the end. */
  const dropAt = $derived.by((): Micros | null => {
    if (!reorder) return null;
    const others = spans.filter((_, i) => project.clips[i]!.id !== reorder!.id);
    if (!others.length) return null;
    return reorder.to < others.length ? others[reorder.to]!.from : others[others.length - 1]!.to;
  });

  // --- songs: move, trim, fades ---

  /** What a move or trim drags: a song or an overlay. */
  type Span = 'sound' | 'overlay';
  type SoundDrag =
    | { kind: 'move'; what: Span; id: string; startX: number; from: Micros; pointerId: number }
    | { kind: 'trim'; what: Span; id: string; edge: Edge; startX: number; from: Micros; pointerId: number }
    | { kind: 'fade'; target: 'sound' | 'clip'; id: string; which: Fade; startX: number; from: Micros; pointerId: number; moved: boolean };
  let soundDrag = $state<SoundDrag | null>(null);
  /** For double-taps on a fade knob: which knob, when. */
  let lastKnobTap: { key: string; at: number } | null = null;

  function capture(e: PointerEvent) {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onSoundDown(e: PointerEvent, st: Soundtrack) {
    if (st.id !== selectedSoundId) return; // a tap selects it; swipes scrub as everywhere
    capture(e);
    movingSound = st.id;
    soundDrag = { kind: 'move', what: 'sound', id: st.id, startX: e.clientX, from: st.start, pointerId: e.pointerId };
  }

  function onSoundEdgeDown(e: PointerEvent, st: Soundtrack, edge: Edge) {
    capture(e);
    soundDrag = { kind: 'trim', what: 'sound', id: st.id, edge, startX: e.clientX, from: edge === 'start' ? st.start : st.start + soundtrackLength(st), pointerId: e.pointerId };
  }

  function onOverlayDown(e: PointerEvent, o: Overlay) {
    if (o.id !== selectedOverlayId) return; // a tap selects it; swipes scrub as everywhere
    capture(e);
    movingOverlay = o.id;
    soundDrag = { kind: 'move', what: 'overlay', id: o.id, startX: e.clientX, from: o.start, pointerId: e.pointerId };
  }

  function onOverlayEdgeDown(e: PointerEvent, o: Overlay, edge: Edge) {
    capture(e);
    soundDrag = { kind: 'trim', what: 'overlay', id: o.id, edge, startX: e.clientX, from: edge === 'start' ? o.start : o.end, pointerId: e.pointerId };
  }

  /** Where a song or an overlay is drawn on the timeline. */
  function spanOf(what: Span, id: string): { start: Micros; end: Micros } | null {
    if (what === 'overlay') return project.overlays.find((o) => o.id === id) ?? null;
    const st = project.soundtracks.find((s) => s.id === id);
    return st ? { start: st.start, end: st.start + soundtrackLength(st) } : null;
  }

  function onKnobDown(e: PointerEvent, target: 'sound' | 'clip', id: string, which: Fade, length: Micros) {
    capture(e);
    soundDrag = { kind: 'fade', target, id, which, startX: e.clientX, from: length, pointerId: e.pointerId, moved: false };
  }

  /** Where a dragged song or overlay may snap: cuts, the playhead, the other songs' and overlays' ends. */
  function snapTargets(except: string): Micros[] {
    const out = [...cutPoints(project), time];
    for (const st of project.soundtracks) if (st.id !== except) out.push(st.start, st.start + soundtrackLength(st));
    for (const o of project.overlays) if (o.id !== except) out.push(o.start, o.end);
    return out;
  }

  function onDragMove(e: PointerEvent) {
    const d = soundDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    const dt = (e.clientX - d.startX) / px;
    const tolerance = SNAP_PX / px;
    if (d.kind === 'move') {
      const span = spanOf(d.what, d.id);
      if (!span) return;
      const len = span.end - span.start;
      const targets = snapTargets(d.id);
      const start = d.from + dt;
      // Snap whichever end is closer to a target.
      const byStart = snapTime(start, targets, tolerance);
      const byEnd = snapTime(start + len, targets, tolerance) - len;
      const next = Math.abs(byStart - start) <= Math.abs(byEnd - start) && byStart !== start ? byStart : byEnd !== start ? byEnd : start;
      (d.what === 'sound' ? onsoundmove : onoverlaymove)(d.id, next);
    } else if (d.kind === 'trim') {
      (d.what === 'sound' ? onsoundtrim : onoverlaytrim)(d.id, d.edge, snapTime(d.from + dt, snapTargets(d.id), tolerance));
    } else {
      if (!d.moved && Math.abs(e.clientX - d.startX) < 4) return;
      d.moved = true;
      const length = Math.max(0, d.which === 'fadeIn' ? d.from + dt : d.from - dt);
      // Back near the corner: no fade.
      const value = length < tolerance ? 0 : length;
      (d.target === 'sound' ? onsoundfade : onclipfade)(d.id, d.which, Math.round(value));
    }
  }

  function onDragUp(e: PointerEvent) {
    const d = soundDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    soundDrag = null;
    movingSound = null;
    movingOverlay = null;
    if (d.kind !== 'fade' || d.moved) return;
    // A double-tap on a knob switches its fade off, or on at DEFAULT_FADE.
    const key = `${d.target}:${d.id}:${d.which}`;
    const now = performance.now();
    if (lastKnobTap?.key === key && now - lastKnobTap.at < 400) {
      lastKnobTap = null;
      (d.target === 'sound' ? onsoundfade : onclipfade)(d.id, d.which, d.from > 0 ? 0 : DEFAULT_FADE);
    } else lastKnobTap = { key, at: now };
  }

  const fadeDragging = (target: 'sound' | 'clip', id: string, which: Fade) =>
    soundDrag?.kind === 'fade' && soundDrag.moved && soundDrag.target === target && soundDrag.id === id && soundDrag.which === which;

  /**
   * A song's waveform, shaped by its volume and fades, as an SVG path in a box `points - 1` wide
   * and 2 high (mirrored around the middle). Without the file's peaks: the gain alone.
   */
  function songWave(st: Soundtrack, widthPx: number): string {
    return wavePath(
      waveAmplitudes({
        peaks: peaks[soundtrackFileKey(st)] ?? null,
        perSecond: PEAKS_PER_SECOND,
        length: soundtrackLength(st),
        points: wavePoints(widthPx),
        sourceAt: (o) => st.in + o,
        gainAt: (o) => soundtrackGainAt(project, st, st.start + o),
      }),
    );
  }

  /** Points along a wave `widthPx` wide: one per 2 pixels, at most 1500. */
  const wavePoints = (widthPx: number) => Math.max(2, Math.min(1500, Math.round(widthPx / 2)));

  /**
   * A clip's own sound from the cut before it to the cut after it, as a wave (like songWave),
   * shaped by its volume, fades and transitions; null until its video's peaks are known.
   */
  function clipWave(i: number, widthPx: number): string | null {
    const clip = project.clips[i]!;
    const wave = clipPeaks.peaks[clip.assetId];
    if (!wave) return null;
    const span = spans[i]!;
    const from = span.from - span.start;
    return wavePath(
      waveAmplitudes({
        peaks: wave,
        perSecond: CLIP_PEAKS_PER_SECOND,
        length: span.to - span.from,
        points: wavePoints(widthPx),
        sourceAt: (o) => sourceAt(clip, from + o),
        gainAt: (o) => clipGainAt(project, i, from + o),
      }),
    );
  }

  /**
   * A clip's own sound level from the cut before it to the cut after it (its volume, fades and
   * transitions), as an SVG polygon in a box as wide as that in seconds and 1 high (100 % at 0.45 of it, 200 % at 0.9).
   */
  function envelope(i: number): string {
    const clip = project.clips[i]!;
    const span = spans[i]!;
    const from = span.from - span.start;
    const to = span.to - span.start;
    const len = span.end - span.start;
    const dIn = i > 0 ? spans[i - 1]!.end - span.start : 0;
    const dOut = i + 1 < spans.length ? span.end - spans[i + 1]!.start : 0;
    // The gain is linear between these, so they draw it exactly.
    const marks = [from, to, clip.audio.fadeIn, len - clip.audio.fadeOut, dIn, dIn / 2, len - dOut, len - dOut / 2].filter((o) => o >= from && o <= to);
    const pts = [...new Set(marks)].sort((a, b) => a - b).map((o) => `${((o - from) / SECOND).toFixed(4)},${(1 - Math.min(2, clipGainAt(project, i, o)) * 0.45).toFixed(4)}`);
    return `0,1 ${pts.join(' ')} ${((to - from) / SECOND).toFixed(4)},1`;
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

<div class="timeline" bind:clientWidth={viewW} bind:this={root} style:--sound-top="{SOUND_TOP}px">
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
    <div class="track" bind:this={track} style:width="{duration * px + viewW}px" style:height="{trackHeight}px">
      <div class="ruler">
        {#each ticks as tick (tick.left)}
          <span class="tick" style:left="{pad + tick.left}px">{tick.label}</span>
        {/each}
      </div>
      <!-- Texts and photos over the video: their own lanes above the clips, placed freely. -->
      {#if !project.overlays.length}
        <button class="add-lane" style:left="{pad + Math.min(time, duration) * px}px" style:top="{overlayTop(0) + OVERLAY_H / 2}px" onpointerdown={(e) => e.stopPropagation()} onclick={onaddtext}>
          <Icon path={mdiTextBoxPlusOutline} size={16} /><span>Add text</span>
        </button>
      {/if}
      {#each project.overlays as o (o.id)}
        {@const selected = o.id === selectedOverlayId}
        {@const shown = Math.max(0, Math.min(o.end, duration) - o.start)}
        <div
          class="overlay"
          class:selected
          class:image={o.kind === 'image'}
          class:missing={o.kind === 'image' && missing.has(o.assetId)}
          class:moving={soundDrag?.kind === 'move' && soundDrag.id === o.id}
          style:left="{pad + o.start * px}px"
          style:width="{Math.max(2, (o.end - o.start) * px)}px"
          style:top="{overlayTop(overlayLaneOf.get(o.id) ?? 0)}px"
          style:height="{OVERLAY_H}px"
          style:background-image={o.kind === 'image' ? `url(${thumbnailUrl(o.assetId)})` : undefined}
          role="button"
          tabindex="0"
          aria-label={o.kind === 'text' ? `Text: ${o.text}` : 'Photo over the video'}
          onclick={() => onselectoverlay(o.id)}
          onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && onselectoverlay(o.id)}
          onpointerdown={(e) => onOverlayDown(e, o)}
          onpointermove={onDragMove}
          onpointerup={onDragUp}
          onpointercancel={onDragUp}
        >
          {#if o.in.kind !== 'none' && o.in.duration > 0}
            <div class="ramp in" style:width="{Math.min(o.in.duration, o.end - o.start) * px}px"></div>
          {/if}
          {#if o.out.kind !== 'none' && o.out.duration > 0}
            <div class="ramp out" style:width="{Math.min(o.out.duration, o.end - o.start) * px}px"></div>
          {/if}
          {#if shown < o.end - o.start}
            <div class="past" style:left="{shown * px}px"></div>
          {/if}
          <span class="overlay-name">
            <Icon path={o.kind === 'text' ? mdiFormatText : missing.has(o.assetId) ? mdiAlertOutline : mdiImageOutline} size={12} />
            {#if o.kind === 'text'}{o.text.split('\n')[0]}{/if}
          </span>
          {#if selected}
            {#each ['start', 'end'] as const as edge (edge)}
              <div
                class="handle small {edge}"
                role="slider"
                tabindex="-1"
                aria-label={edge === 'start' ? 'Trim text start' : 'Trim text end'}
                aria-valuenow={edge === 'start' ? o.start : o.end}
                onpointerdown={(e) => onOverlayEdgeDown(e, o, edge)}
                onpointermove={onDragMove}
                onpointerup={onDragUp}
                onpointercancel={onDragUp}
              ></div>
            {/each}
          {/if}
        </div>
      {/each}

      {#each project.clips as clip, i (clip.id)}
        {@const selected = clip.id === selectedId && !selectedSoundId && !selectedOverlayId}
        <div
          class="clip"
          class:selected
          class:image={clip.kind === 'image'}
          class:lifted={reorder?.id === clip.id}
          class:missing={missing.has(clip.assetId)}
          style:left="{pad + spans[i]!.from * px}px"
          style:width="{Math.max(2, (spans[i]!.to - spans[i]!.from) * px)}px"
          style:top="{CLIP_TOP}px"
          style:height="{HEIGHT}px"
          style:background-image="url({thumbnailUrl(clip.assetId)})"
          role="button"
          tabindex="0"
          aria-label="{clip.kind === 'image' ? 'Photo' : 'Video'} clip {i + 1}"
          onclick={() => onselect(clip.id)}
          onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && onselect(clip.id)}
          onpointerdown={(e) => onClipDown(e, clip)}
          onpointermove={onClipMove}
          onpointerup={onClipUp}
          onpointercancel={onClipUp}
          oncontextmenu={(e) => (press || reorder) && e.preventDefault()}
        >
          {#if tiles[i]?.length && !missing.has(clip.assetId)}
            <div class="film" aria-hidden="true">
              {#each tiles[i]! as tile (tile.start)}
                {@const url = filmstrip.url(clip.assetId, tile.source)}
                {#if url}
                  <div class="tile" style:left="{(tile.start - spans[i]!.from) * px}px" style:width="{tile.length * px}px" style:background-image="url({url})"></div>
                {/if}
              {/each}
            </div>
          {/if}
          {#if missing.has(clip.assetId)}
            <span class="gone" title="This file isn’t in Immich any more"><Icon path={mdiAlertOutline} size={16} /></span>
          {/if}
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
        <!-- Beside the selected clip's trim handle (22 px) rather than on it: its 44 px target clear of the handle. -->
        {@const shift = clip.id === selectedId ? 44 : project.clips[i + 1]!.id === selectedId ? -44 : 0}
        {@const overlap = overlapAfter(project, i)}
        {#if overlap > 0}
          <div class="overlap" style:left="{pad + (cut - overlap / 2) * px}px" style:width="{overlap * px}px" style:top="{CLIP_TOP}px" style:height="{HEIGHT}px" aria-hidden="true"></div>
        {/if}
        <button
          class="junction"
          class:set={!!clip.transition}
          class:open={menu?.id === clip.id}
          style:left="{pad + cut * px + shift}px"
          style:top="{CLIP_TOP + HEIGHT / 2}px"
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

      {#if trimSnap !== null}
        <div class="snapline" style:left="{pad + trimSnap * px}px" aria-hidden="true"></div>
      {/if}
      {#if reorder && dropAt !== null}
        {@const clip = project.clips.find((c) => c.id === reorder!.id)}
        <div class="drop" style:left="{pad + dropAt * px}px" style:top="{CLIP_TOP - 4}px" style:height="{HEIGHT + 8}px" aria-hidden="true"></div>
        {#if clip}
          <div
            class="ghost"
            style:left="{reorder.left}px"
            style:top="{CLIP_TOP - 8}px"
            style:height="{HEIGHT}px"
            style:background-image="url({thumbnailUrl(clip.assetId)})"
            aria-hidden="true"
          ></div>
        {/if}
      {/if}

      <!-- Each clip's own sound, under it. -->
      {#each project.clips as clip, i (clip.id)}
        {@const span = spans[i]!}
        {@const w = Math.max(2, (span.to - span.from) * px)}
        {#if clip.kind === 'video'}
          {@const selected = clip.id === selectedId && !selectedSoundId && !selectedOverlayId}
          {@const wave = clip.audio.muted ? null : clipWave(i, w)}
          <div
            class="clip-sound"
            class:selected
            class:muted={clip.audio.muted}
            style:left="{pad + span.from * px}px"
            style:width="{w}px"
            style:top="{SOUND_TOP}px"
            style:height="{SOUND_H}px"
            role="button"
            tabindex="0"
            aria-label="Sound of clip {i + 1}"
            onclick={() => onselectclipsound(clip.id)}
            onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && onselectclipsound(clip.id)}
          >
            {#if wave}
              <svg class="wave" viewBox="0 0 {wavePoints(w) - 1} 2" preserveAspectRatio="none" aria-hidden="true">
                <path d={wave} />
              </svg>
            {:else}
              <!-- Until the peaks are known (or for a video too big to read): the level alone. -->
              <svg viewBox="0 0 {Math.max(0.001, (span.to - span.from) / SECOND)} 1" preserveAspectRatio="none" aria-hidden="true">
                <polygon points={envelope(i)} />
              </svg>
            {/if}
            {#if clip.audio.muted}
              <span class="tag">muted</span>
            {:else if clipPeaks.silent.has(clip.assetId)}
              <span class="tag">no sound</span>
            {:else if clip.audio.volume !== 1}
              <span class="tag">{Math.round(clip.audio.volume * 100)} %</span>
            {/if}
            {#if selected && !clip.audio.muted}
              {@const len = span.end - span.start}
              {#each [['fadeIn', clip.audio.fadeIn, span.start + clip.audio.fadeIn], ['fadeOut', clip.audio.fadeOut, span.end - clip.audio.fadeOut]] as const as [which, length, at] (which)}
                {#if at >= span.from && at <= span.to && len > 0}
                  <div
                    class="knob"
                    class:on={length > 0}
                    style:left="{(at - span.from) * px}px"
                    role="slider"
                    tabindex="-1"
                    aria-label={which === 'fadeIn' ? 'Fade in' : 'Fade out'}
                    aria-valuenow={length}
                    onpointerdown={(e) => onKnobDown(e, 'clip', clip.id, which, length)}
                    onpointermove={onDragMove}
                    onpointerup={onDragUp}
                    onpointercancel={onDragUp}
                  >
                    {#if fadeDragging('clip', clip.id, which)}<span class="readout">{(length / SECOND).toFixed(1)} s</span>{/if}
                  </div>
                {/if}
              {/each}
            {/if}
          </div>
        {/if}
      {/each}

      <!-- Music: its own lanes, placed freely. -->
      {#if !project.soundtracks.length}
        <button class="add-lane" style:left="{pad + Math.min(time, duration) * px}px" style:top="{MUSIC_TOP + LANE_H / 2}px" onpointerdown={(e) => e.stopPropagation()} onclick={onaddmusic}>
          <Icon path={mdiMusicNotePlus} size={18} /><span>Add music</span>
        </button>
      {/if}
      {#each project.soundtracks as st (st.id)}
        {@const selected = st.id === selectedSoundId}
        {@const len = soundtrackLength(st)}
        {@const w = Math.max(2, len * px)}
        {@const audible = soundtrackEnd(project, st) - st.start}
        {@const missing = !hasFile(st)}
        <div
          class="song"
          class:selected
          class:missing
          class:moving={soundDrag?.kind === 'move' && soundDrag.id === st.id}
          style:left="{pad + st.start * px}px"
          style:width="{w}px"
          style:top="{MUSIC_TOP + (lanes.get(st.id) ?? 0) * (LANE_H + LANE_GAP)}px"
          style:height="{LANE_H}px"
          role="button"
          tabindex="0"
          aria-label="Music: {st.name}"
          onclick={() => onselectsound(st.id)}
          onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && onselectsound(st.id)}
          onpointerdown={(e) => onSoundDown(e, st)}
          onpointermove={onDragMove}
          onpointerup={onDragUp}
          onpointercancel={onDragUp}
        >
          <svg class="wave" viewBox="0 0 {Math.max(1, Math.min(1500, Math.round(w / 2)) - 1)} 2" preserveAspectRatio="none" aria-hidden="true">
            <path d={songWave(st, w)} />
          </svg>
          {#if audible < len}
            <!-- Past the project's end: not heard. -->
            <div class="past" style:left="{audible * px}px"></div>
          {/if}
          <span class="song-name">
            {#if missing}<Icon path={mdiAlertOutline} size={12} />{/if}
            {st.name}
          </span>
          {#if selected}
            {#each [['fadeIn', st.fadeIn, Math.min(st.fadeIn, audible)], ['fadeOut', st.fadeOut, Math.max(0, audible - st.fadeOut)]] as const as [which, length, at] (which)}
              <div
                class="knob"
                class:on={length > 0}
                style:left="{at * px}px"
                role="slider"
                tabindex="-1"
                aria-label={which === 'fadeIn' ? 'Fade in' : 'Fade out'}
                aria-valuenow={length}
                onpointerdown={(e) => onKnobDown(e, 'sound', st.id, which, length)}
                onpointermove={onDragMove}
                onpointerup={onDragUp}
                onpointercancel={onDragUp}
              >
                {#if fadeDragging('sound', st.id, which)}<span class="readout">{(length / SECOND).toFixed(1)} s</span>{/if}
              </div>
            {/each}
            {#each ['start', 'end'] as const as edge (edge)}
              <div
                class="handle small {edge}"
                role="slider"
                tabindex="-1"
                aria-label={edge === 'start' ? 'Trim music start' : 'Trim music end'}
                aria-valuenow={edge === 'start' ? st.start : st.start + len}
                onpointerdown={(e) => onSoundEdgeDown(e, st, edge)}
                onpointermove={onDragMove}
                onpointerup={onDragUp}
                onpointercancel={onDragUp}
              ></div>
            {/each}
          {/if}
        </div>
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
    /* Swipes scroll natively (sideways: scrub; up and down: the tools under it on phones);
       pinches are handled here (no page zoom). */
    touch-action: pan-x pan-y;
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
  /* A trimmed end sitting on a song's or text's end, or the playhead: across the whole timeline. */
  .snapline {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: #ff2d92;
    z-index: 6;
    pointer-events: none;
  }
  /* Frames along a video clip, over its Immich thumbnail (shown until they are in). */
  .film {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: inherit;
    pointer-events: none;
  }
  .tile {
    position: absolute;
    top: 0;
    bottom: 0;
    background-size: cover;
    background-position: center;
    box-shadow: inset -1px 0 0 rgba(0, 0, 0, 0.35);
  }
  /* A clip whose file is gone from Immich (no thumbnail either). */
  .clip.missing {
    background: repeating-linear-gradient(135deg, #3a2a10 0 6px, #2a2010 6px 12px);
  }
  .gone {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #ffcf70;
    pointer-events: none;
  }
  .clip.lifted {
    opacity: 0.35;
  }
  /* While a clip is lifted: where it would go, and the clip under the finger. */
  .drop {
    position: absolute;
    width: 4px;
    margin-left: -2px;
    border-radius: 2px;
    background: var(--accent);
    box-shadow: 0 0 6px var(--accent);
    z-index: 6;
    pointer-events: none;
  }
  .ghost {
    position: absolute;
    width: 96px;
    margin-left: -48px;
    border-radius: 6px;
    background-color: #2d2d2d;
    background-size: cover;
    background-position: center;
    box-shadow:
      0 0 0 2px var(--accent),
      0 8px 20px rgba(0, 0, 0, 0.7);
    transform: scale(1.05);
    z-index: 7;
    pointer-events: none;
  }
  .clip.selected {
    box-shadow: 0 0 0 1px #000;
    z-index: 1;
  }
  /* The selection outline, over the filmstrip's frames. */
  .clip.selected::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 3px var(--accent);
    pointer-events: none;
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
  /* Phones: the timeline is at the top of a scrolling area that would cut off a menu above it,
     so the menu opens under the clips. */
  @media not ((min-width: 900px) and (orientation: landscape)) {
    .transition-menu {
      bottom: auto;
      top: var(--sound-top); /* under the clips */
    }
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
  .clip-sound {
    position: absolute;
    box-sizing: border-box;
    border-radius: 4px;
    background: #1d2a24;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1);
  }
  .clip-sound svg,
  .song svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .clip-sound .wave path {
    fill: #4fbf8ab3;
  }
  .clip-sound polygon {
    fill: #4fbf8a99;
    stroke: #6fe0a8;
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
  }
  .clip-sound.muted {
    background: repeating-linear-gradient(135deg, #2a2a2a 0 4px, #222 4px 8px);
  }
  .clip-sound.selected,
  .song.selected {
    box-shadow:
      inset 0 0 0 2px var(--accent),
      0 0 0 1px #000;
    z-index: 1;
  }
  .tag {
    position: absolute;
    right: 3px;
    bottom: 2px;
    font-size: 10px;
    line-height: 1;
    padding: 1px 3px;
    border-radius: 3px;
    background: rgba(0, 0, 0, 0.6);
    pointer-events: none;
  }
  .song {
    position: absolute;
    box-sizing: border-box;
    border-radius: 6px;
    background: #2a2140;
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12);
  }
  .song.selected {
    touch-action: none;
    cursor: move;
  }
  .song.moving {
    opacity: 0.85;
    z-index: 4;
  }
  .song.missing {
    background: repeating-linear-gradient(135deg, #3a2a10 0 6px, #2a2010 6px 12px);
  }
  .wave path {
    fill: #a98bff;
  }
  .past {
    position: absolute;
    top: 0;
    bottom: 0;
    right: 0;
    background: rgba(0, 0, 0, 0.6);
    border-radius: 0 6px 6px 0;
    pointer-events: none;
  }
  .song-name {
    position: absolute;
    left: 6px;
    top: 2px;
    right: 6px;
    display: flex;
    align-items: center;
    gap: 3px;
    font-size: 10px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-shadow: 0 1px 2px #000;
    pointer-events: none;
  }
  .handle.small {
    width: 16px;
  }
  .handle.small::after {
    left: 6px;
  }
  .handle.small.start {
    left: -16px;
  }
  .handle.small.end {
    right: -16px;
  }
  /* A fade knob: a 28 px target around a small dot at the top of the sound. */
  .knob {
    position: absolute;
    top: -8px;
    width: 28px;
    height: 28px;
    margin-left: -14px;
    touch-action: none;
    cursor: ew-resize;
    z-index: 5;
  }
  .knob::after {
    content: '';
    position: absolute;
    left: 8px;
    top: 8px;
    width: 12px;
    height: 12px;
    box-sizing: border-box;
    border-radius: 50%;
    background: #fff;
    border: 2px solid var(--accent);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
  }
  .knob.on::after {
    background: var(--accent);
    border-color: #fff;
  }
  .readout {
    position: absolute;
    bottom: 100%;
    left: 50%;
    transform: translateX(-50%);
    padding: 2px 5px;
    border-radius: 4px;
    font-size: 11px;
    white-space: nowrap;
    background: #000c;
    pointer-events: none;
  }
  .overlay {
    position: absolute;
    box-sizing: border-box;
    border-radius: 5px;
    background-color: #3b3016;
    background-size: auto 100%;
    background-repeat: repeat-x;
    box-shadow: inset 0 0 0 1px rgba(255, 210, 120, 0.25);
  }
  .overlay.image {
    background-color: #2d2d2d;
  }
  .overlay.missing {
    background: repeating-linear-gradient(135deg, #3a2a10 0 6px, #2a2010 6px 12px);
  }
  .overlay.selected {
    box-shadow:
      inset 0 0 0 2px var(--accent),
      0 0 0 1px #000;
    z-index: 1;
    touch-action: none;
    cursor: move;
  }
  .overlay.moving {
    opacity: 0.85;
    z-index: 4;
  }
  /* The in and out animations: a lighter wedge at each end. */
  .ramp {
    position: absolute;
    top: 0;
    bottom: 0;
    pointer-events: none;
  }
  .ramp.in {
    left: 0;
    background: linear-gradient(to right, rgba(255, 255, 255, 0.28), transparent);
    border-radius: 5px 0 0 5px;
  }
  .ramp.out {
    right: 0;
    background: linear-gradient(to left, rgba(255, 255, 255, 0.28), transparent);
    border-radius: 0 5px 5px 0;
  }
  .overlay-name {
    position: absolute;
    inset: 0 6px;
    display: flex;
    align-items: center;
    gap: 3px;
    font-size: 11px;
    color: #ffe2a8;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-shadow: 0 1px 2px #000;
    pointer-events: none;
  }
  .overlay.image .overlay-name {
    color: #fff;
  }
  .add-lane {
    position: absolute;
    transform: translate(-50%, -50%);
    min-height: 32px;
    padding: 4px 12px;
    gap: 4px;
    font-size: 13px;
    border-radius: 16px;
    background: var(--panel-2);
    border: 1px dashed var(--line);
    white-space: nowrap;
    z-index: 2;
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
