<script lang="ts">
  import { FONT_FILES } from '../fonts.ts';
  import { overlayImages } from '../overlay-images.svelte.ts';
  // Export: renders the project to an MP4 in this browser, then saves it to Immich next to the
  // original (or downloads it). Shows what will be made, progress with a cancel button, and the
  // result.
  import {
    AUDIO_CODECS,
    FRAME_RATES,
    QUALITIES,
    SHORT_EDGES,
    VIDEO_CODECS,
    audioBitrate,
    estimateBytes,
    formatBytes,
    outputCanvas,
    usableSettings,
    videoBitrate,
    type AudioCodecId,
    type ExportSettings,
    type QualityId,
    type VideoCodecId,
  } from '@immich-video/media';
  import { encodableCodecs, type ExportStage } from '@immich-video/media/export';
  import { runExport } from '@immich-video/media/export-run';
  import { formatTime, projectDuration, SECOND, type Project } from '@immich-video/timeline';
  import { untrack } from 'svelte';
  import { mdiClose, mdiDownload, mdiImageMultiple } from '@mdi/js';
  import { originalUrl, playbackUrl, thumbnailUrl } from '../api.ts';
  import { download, renderFilename, saveRender, type SaveStep } from '../render.ts';
  import Icon from './Icon.svelte';
  import { lutLibrary } from '../luts.svelte.ts';
  import { exportNotice, type ExportNotice } from '../export-notice.ts';

  let {
    project,
    anchorName,
    music,
    onsaved,
    onclose,
  }: {
    project: Project;
    anchorName: string;
    /** The soundtracks' files on this device, by soundtrackFileKey. */
    music: () => Map<string, Blob>;
    /** The export is in Immich: its asset id. */
    onsaved: (assetId: string) => void;
    onclose: () => void;
  } = $props();

  type State =
    | { kind: 'checking' }
    | { kind: 'ready' }
    | { kind: 'unsupported'; reason: string }
    | { kind: 'running'; fraction: number; label: string }
    | { kind: 'done'; assetId: string | null }
    | { kind: 'error'; message: string };

  let status = $state<State>({ kind: 'checking' });
  /** Shown while exporting and after: software fallbacks, missing sound, partly failed saves. */
  let warnings = $state<string[]>([]);
  let decoderFallbacks = $state<string[]>([]);
  let encoderFallback = $state<string | null>(null);
  const shownWarnings = $derived([
    ...(encoderFallback ? [`The hardware video encoder failed, so the software encoder is used (slower). Reason: ${encoderFallback}`] : []),
    ...(decoderFallbacks.length
      ? [
          `Hardware decoding failed for ${decoderFallbacks.length === 1 ? 'a video, so it is' : `${decoderFallbacks.length} videos, so they are`} decoded in software (slower). Reason: ${decoderFallbacks[0]}`,
        ]
      : []),
    ...warnings,
  ]);
  let target = $state<'immich' | 'download'>('immich');
  let controller: AbortController | null = null;
  /** The progress in a notification, in an installed web app. */
  let notice: ExportNotice | null = null;

  // The settings last used on this device (a convenience: missing in private windows is fine).
  const SETTINGS_KEY = 'immich-video.export-settings';
  function savedSettings(): unknown {
    try {
      return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
    } catch {
      return null;
    }
  }
  let settings = $state<ExportSettings | null>(null);
  let encodable = $state<{ video: VideoCodecId[]; audio: AudioCodecId[] }>({ video: [], audio: [] });
  $effect(() => {
    if (!settings) return;
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // not stored: the defaults come back next time
    }
  });

  const seconds = $derived(projectDuration(project) / SECOND);
  const out = $derived(outputCanvas(project.canvas, settings ?? { shortEdge: null, fps: null }));
  const outFps = $derived(out.fps.num / out.fps.den);
  const shortEdge = $derived(Math.min(project.canvas.width, project.canvas.height));
  const projectFps = $derived(project.canvas.fps.num / project.canvas.fps.den);
  const rates = $derived(
    settings ? { video: videoBitrate(settings.video, out.width, out.height, outFps, settings.quality), audio: settings.audio ? audioBitrate(settings.audio, settings.quality) : 0 } : null,
  );
  const fpsLabel = (f: number) => (Number.isInteger(f) ? String(f) : f.toFixed(2));

  // What this browser can encode at the output size (4K may lack codecs that 1080p has). Keyed by
  // the size as a string, so changing other settings doesn't probe again.
  const outSize = $derived(`${out.width}x${out.height}`);
  $effect(() => {
    const [width, height] = outSize.split('x').map(Number) as [number, number];
    if (typeof VideoEncoder === 'undefined') {
      status = { kind: 'unsupported', reason: 'This browser can’t encode video (no WebCodecs). Try a current Chrome, Edge, Safari or Firefox, over HTTPS.' };
      return;
    }
    let stale = false;
    encodableCodecs(width, height).then(
      (codecs) => {
        if (stale) return;
        encodable = codecs;
        const next = usableSettings(untrack(() => settings) ?? savedSettings(), codecs);
        if (!next) status = { kind: 'unsupported', reason: `This browser can’t encode video at ${width}×${height}.` };
        else {
          settings = next;
          if (untrack(() => status.kind) === 'checking' || untrack(() => status.kind) === 'unsupported') status = { kind: 'ready' };
        }
      },
      (e) => (status = { kind: 'unsupported', reason: e instanceof Error ? e.message : String(e) }),
    );
    return () => (stale = true);
  });

  function set<K extends keyof ExportSettings>(key: K, value: ExportSettings[K]) {
    if (settings) settings = { ...settings, [key]: value };
  }

  const STAGES: Record<ExportStage, string> = {
    opening: 'Opening the videos',
    sound: 'Mixing the sound',
    pictures: 'Rendering',
    finishing: 'Finishing the file',
  };
  const STEPS: Record<SaveStep, string> = {
    upload: 'Uploading to Immich',
    details: 'Copying date, place and albums',
    stack: 'Stacking with the original',
    cleanup: 'Tidying up',
  };

  // Phones and tablets pause a page in the background (another app or tab, or the screen locked),
  // and the export with it. Desktop browsers keep it running: the export uses no timers or
  // animation frames, which is what they slow down in background tabs.
  const handheld =
    /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  /** The page went to the background during this export (on a phone the export paused then). */
  let wasHidden = $state(false);

  // Progress in the tab's title, so it can be followed from another tab. The result stays there
  // until the page is looked at again.
  const pageTitle = document.title;
  const titleText = $derived(
    status.kind === 'running'
      ? `${Math.round(status.fraction * 100)} % · Exporting`
      : status.kind === 'done'
        ? '✓ Export done'
        : status.kind === 'error'
          ? '✗ Export failed'
          : null,
  );
  let seen = $state(true);
  $effect(() => {
    document.title = titleText && (status.kind === 'running' || !seen) ? `${titleText} · ${pageTitle}` : pageTitle;
  });
  $effect(() => () => (document.title = pageTitle));
  $effect(() => {
    if (status.kind === 'running') notice?.progress(status.fraction, status.label);
  });

  // The screen wake lock ends whenever the page is hidden: ask again when it is back.
  let wakeLock: WakeLockSentinel | null = null;
  async function keepAwake() {
    if (wakeLock && !wakeLock.released) return;
    wakeLock = (await navigator.wakeLock?.request('screen').catch(() => null)) ?? null;
  }
  function onVisibility() {
    const hidden = document.visibilityState === 'hidden';
    seen = !hidden;
    if (status.kind !== 'running') return;
    if (hidden) wasHidden = true;
    else void keepAwake();
  }

  async function start(chosen: ExportSettings) {
    controller = new AbortController();
    const signal = controller.signal;
    // First, while the click still counts: asking for the notification permission needs it.
    const shown = (notice = exportNotice());
    status = { kind: 'running', fraction: 0, label: STAGES.opening };
    // Keep the screen on: phones stop the page (and the export) when it locks.
    await keepAwake();
    wasHidden = false;
    warnings = [];
    decoderFallbacks = [];
    encoderFallback = null;
    try {
      const musicFiles = music();
      await lutLibrary.load();
      const missing = [...new Set(project.clips.filter((c) => c.color.lut && !lutLibrary.map.has(c.color.lut.id)).map((c) => c.color.lut!.name))];
      if (missing.length) warnings = [...warnings, `Not in this browser, so left out: the custom look${missing.length > 1 ? 's' : ''} ${missing.join(', ')}.`];
      const { file, silent, release } = await runExport(project, {
        settings: chosen,
        signal,
        luts: lutLibrary.map,
        sources: {
          videoUrls: (id) => [originalUrl(id), playbackUrl(id)],
          copyUrl: playbackUrl,
          image: loadImage,
          music: musicFiles,
          // A copy: the export closes its bitmaps, the preview keeps using the cached ones.
          overlayImage: async (id) => createImageBitmap(await overlayImages.get(id)),
          fonts: FONT_FILES,
          requestInit: { credentials: 'same-origin' },
        },
        // Rendering is most of the work; uploading gets the last 10 % of the bar.
        onFallback: (codec, reason) => {
          if (codec === 'encoder') encoderFallback = reason;
          else decoderFallbacks = [...decoderFallbacks, reason];
        },
        onProgress: (f, stage) => (status = { kind: 'running', fraction: f * (target === 'immich' ? 0.9 : 1), label: STAGES[stage] }),
      });
      if (silent && encodable.audio.length === 0) warnings = [...warnings, 'This browser can’t encode sound, so the video is silent.'];
      if (target === 'download') {
        download(file, renderFilename(anchorName));
        // The browser copies the file to Downloads from the stored one: free it a minute later.
        setTimeout(() => void release(), 60_000);
        status = { kind: 'done', assetId: null };
        shown.done('The video is in your downloads.');
        return;
      }
      const id = await saveRender(
        project,
        file,
        (step, f) => (status = { kind: 'running', fraction: 0.9 + (step === 'upload' ? f * 0.09 : 0.09), label: STEPS[step] }),
        (w) => (warnings = [...warnings, w]),
      ).finally(() => release());
      status = { kind: 'done', assetId: id };
      shown.done('The video is saved in Immich.');
      onsaved(id);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        status = { kind: 'ready' };
        shown.clear();
      } else {
        status = { kind: 'error', message: e instanceof Error ? e.message : String(e) };
        shown.failed(status.message);
      }
    } finally {
      notice = null;
      void wakeLock?.release().catch(() => {});
      wakeLock = null;
      controller = null;
    }
  }

  /** A photo, as big as Immich offers it (full size where enabled, else the preview), upright. */
  async function loadImage(id: string): Promise<ImageBitmap> {
    for (const size of ['fullsize', 'preview'] as const) {
      const res = await fetch(thumbnailUrl(id, size), { credentials: 'same-origin' });
      if (res.ok) return createImageBitmap(await res.blob(), { imageOrientation: 'from-image' });
    }
    throw new Error('A photo of the project couldn’t be loaded.');
  }

  function close() {
    if (status.kind === 'running' && !confirm('Stop the export?')) return;
    controller?.abort();
    onclose();
  }
</script>

<svelte:document onvisibilitychange={onVisibility} />

<div class="backdrop" role="presentation" onclick={close}></div>
<div class="sheet" role="dialog" aria-label="Export">
  <header>
    <button class="icon" onclick={close} aria-label="Close"><Icon path={mdiClose} /></button>
    <strong>Export</strong>
  </header>

  <div class="body">
    <dl class="facts">
      <dt>Length</dt>
      <dd>{formatTime(projectDuration(project))}</dd>
      <dt>Size</dt>
      <dd>{out.width} × {out.height}, {fpsLabel(outFps)} fps</dd>
      {#if settings && rates}
        <dt>File</dt>
        <dd>
          MP4, {VIDEO_CODECS[settings.video].label}{settings.audio ? ` + ${AUDIO_CODECS[settings.audio].label}` : ', no sound'}, about
          {formatBytes(estimateBytes(seconds, rates.video, rates.audio))}
          <span class="muted">({((rates.video + rates.audio) / 1e6).toFixed(1)} Mbit/s)</span>
        </dd>
      {/if}
    </dl>

    {#if status.kind === 'checking'}
      <p class="msg">Checking what this browser can encode…</p>
    {:else if status.kind === 'unsupported'}
      <p class="msg error">{status.reason}</p>
    {:else if status.kind === 'ready' && settings}
      {@const s = settings}
      <details class="options">
        <summary>Options</summary>
        <div class="label">Video format</div>
        <div class="chips">
          {#each Object.entries(VIDEO_CODECS) as [id, c] (id)}
            {@const ok = encodable.video.includes(id as VideoCodecId)}
            <button class:active={s.video === id} disabled={!ok} title={ok ? c.note : 'This browser can’t encode it at this size'} onclick={() => set('video', id as VideoCodecId)}
              >{c.label}</button
            >
          {/each}
        </div>
        <p class="note">{VIDEO_CODECS[s.video].note}</p>
        <div class="label">Quality</div>
        <div class="chips">
          {#each Object.entries(QUALITIES) as [id, q] (id)}
            <button class:active={s.quality === id} onclick={() => set('quality', id as QualityId)}>{q.label}</button>
          {/each}
        </div>
        <div class="row">
          <label>
            <span class="label">Resolution</span>
            <select value={s.shortEdge ?? ''} onchange={(e) => set('shortEdge', e.currentTarget.value ? Number(e.currentTarget.value) : null)}>
              <option value="">Project ({project.canvas.width} × {project.canvas.height})</option>
              {#each SHORT_EDGES.filter((p) => p < shortEdge) as p (p)}<option value={p}>{p}p</option>{/each}
            </select>
          </label>
          <label>
            <span class="label">Frame rate</span>
            <select value={s.fps ?? ''} onchange={(e) => set('fps', e.currentTarget.value ? Number(e.currentTarget.value) : null)}>
              <option value="">Project ({fpsLabel(projectFps)} fps)</option>
              {#each FRAME_RATES as f (f)}<option value={f}>{f} fps</option>{/each}
            </select>
          </label>
          <label>
            <span class="label">Sound</span>
            <select value={s.audio ?? ''} onchange={(e) => set('audio', (e.currentTarget.value || null) as AudioCodecId | null)}>
              {#each encodable.audio as a (a)}<option value={a}>{AUDIO_CODECS[a].label}</option>{/each}
              <option value="">No sound</option>
            </select>
          </label>
        </div>
        <label class="check">
          <input type="checkbox" checked={s.acceleration === 'auto'} onchange={(e) => set('acceleration', e.currentTarget.checked ? 'auto' : 'software')} />
          <span>Use hardware decoding and encoding <small>faster; turn off if exports fail or look wrong</small></span>
        </label>
        <label class="check">
          <input type="checkbox" checked={s.source === 'fast'} onchange={(e) => set('source', e.currentTarget.checked ? 'fast' : 'original')} />
          <span>Read Immich’s smaller copies when they are big enough <small>much faster for smaller exports; off: always the original files</small></span>
        </label>
      </details>
      <div class="choice" role="radiogroup" aria-label="Save to">
        <button class:active={target === 'immich'} role="radio" aria-checked={target === 'immich'} onclick={() => (target = 'immich')}>
          <Icon path={mdiImageMultiple} /><span>Save to Immich<small>next to the original, same date, place and albums</small></span>
        </button>
        <button class:active={target === 'download'} role="radio" aria-checked={target === 'download'} onclick={() => (target = 'download')}>
          <Icon path={mdiDownload} /><span>Download<small>an MP4 on this device</small></span>
        </button>
      </div>
      {#if target === 'immich'}<p class="note">A previous export of this project moves to Immich’s trash.</p>{/if}
      {#if !encodable.audio.length}<p class="note warn">This browser can’t encode sound: the video will be silent.</p>{/if}
      <p class="note">Takes about as long as the video{seconds > 60 ? ', or longer on phones' : ''}.</p>
      {#if handheld}
        <p class="note warn">Keep this page in front and the screen on until the export is done: switching to another app or tab, or locking the screen, pauses it.</p>
      {:else}
        <p class="note">You can switch to another tab meanwhile; the progress shows in this tab’s title. Keep this tab open.</p>
      {/if}
      <button class="primary go" onclick={() => start(s)}>Export</button>
    {:else if status.kind === 'running'}
      <p class="msg">{status.label}… {Math.round(status.fraction * 100)} %</p>
      <progress max="1" value={status.fraction}></progress>
      {#each shownWarnings as w (w)}<p class="note warn">{w}</p>{/each}
      {#if handheld}
        <p class="note warn">Keep this page in front and the screen on{wasHidden ? ': the export paused while the page was in the background' : ''}.</p>
      {:else}
        <p class="note">You can switch to another tab; the progress shows in the tab’s title.</p>
      {/if}
      <button onclick={() => controller?.abort()}>Cancel</button>
    {:else if status.kind === 'done'}
      {#if status.assetId}
        <p class="msg">Saved to Immich.</p>
        <a class="button primary go" href="/photos/{status.assetId}">Open it in Immich</a>
      {:else}
        <p class="msg">Downloaded.</p>
      {/if}
      {#each shownWarnings as w (w)}<p class="note warn">{w}</p>{/each}
      <button onclick={onclose}>Back to the editor</button>
    {:else if status.kind === 'error'}
      <p class="msg error">Export failed: {status.message}</p>
      <button onclick={onclose}>Close</button>
    {/if}
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: 10;
  }
  .sheet {
    position: fixed;
    left: 50%;
    bottom: 0;
    transform: translateX(-50%);
    width: min(100%, 520px);
    max-height: 90dvh;
    display: flex;
    flex-direction: column;
    background: var(--panel);
    border-radius: 16px 16px 0 0;
    z-index: 11;
    padding-bottom: env(safe-area-inset-bottom);
  }
  @media (min-width: 900px) and (orientation: landscape) {
    .sheet {
      top: 50%;
      bottom: auto;
      transform: translate(-50%, -50%);
      border-radius: 16px;
    }
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border-bottom: 1px solid var(--line);
  }
  .body {
    padding: 12px 16px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    overflow-y: auto;
  }
  .facts {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 4px 12px;
    margin: 0;
    font-size: 14px;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
  }
  .msg {
    margin: 4px 0;
  }
  .error {
    color: var(--danger);
  }
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 13px;
  }
  .warn {
    color: #ffd27a;
  }
  .muted {
    color: var(--muted);
  }
  .options {
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 6px 12px 10px;
  }
  .options summary {
    cursor: pointer;
    min-height: 32px;
    display: flex;
    align-items: center;
    font-weight: 600;
  }
  .options[open] summary {
    margin-bottom: 4px;
  }
  .label {
    color: var(--muted);
    font-size: 12px;
    margin: 8px 0 4px;
    display: block;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chips button {
    min-height: 36px;
    padding: 4px 12px;
    font-size: 13px;
  }
  .options .row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
    gap: 8px;
  }
  select {
    width: 100%;
    min-height: 40px;
    background: var(--panel-2);
    color: var(--text);
    border: 0;
    border-radius: 10px;
    padding: 0 8px;
    font: inherit;
    font-size: 14px;
  }
  .check {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    margin-top: 10px;
    font-size: 14px;
  }
  .check input {
    margin-top: 3px;
    accent-color: var(--accent);
  }
  .check small {
    display: block;
  }
  .choice {
    display: grid;
    gap: 6px;
  }
  .choice button {
    justify-content: flex-start;
    text-align: left;
    gap: 12px;
    padding: 10px 12px;
  }
  .choice span {
    display: flex;
    flex-direction: column;
  }
  small {
    color: var(--muted);
    font-size: 12px;
  }
  progress {
    width: 100%;
    height: 10px;
    accent-color: var(--accent);
  }
  .go {
    align-self: stretch;
    justify-content: center;
  }
  a.button {
    display: flex;
    align-items: center;
    min-height: var(--hit);
    border-radius: 10px;
    text-decoration: none;
    font-weight: 600;
  }
</style>
