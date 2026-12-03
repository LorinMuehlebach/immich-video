// Runs an export in a worker (export-worker.ts), or on the page where the worker can't (no
// OffscreenCanvas WebGL or WebCodecs in workers, or no fonts there for the project's texts):
// the same exportProject, the same options and result. What the sources would fetch or decode
// on the page is done here first (photos, music) and handed over as data.
import { soundtrackFileKey, type Project } from '@immich-video/timeline';
import { decodeMusic, exportProject, type ExportOptions, type ExportResult } from './export.ts';
import type { FromWorker, StartMessage, ToWorker } from './export-protocol.ts';
import type { Pcm } from './mix.ts';

export interface RunResult extends ExportResult {
  /** Where it ran, and why not in the worker when it didn't. */
  ranIn: 'worker' | 'page';
  pageReason: string | null;
}

const log = (...args: unknown[]) => console.info('[immich-video export]', ...args);

/** Exports `project` like exportProject, in a worker where it can. */
export async function runExport(project: Project, options: ExportOptions): Promise<RunResult> {
  if (typeof Worker === 'undefined') return onPage(project, options, 'no workers');
  const message = await prepare(project, options);
  let worker: Worker;
  try {
    worker = new Worker(new URL('./export-worker.ts', import.meta.url), { type: 'module', name: 'immich-video export' });
  } catch (e) {
    close(message);
    return onPage(project, options, `the worker can’t start (${e instanceof Error ? e.message : String(e)})`);
  }
  const outcome = await inWorker(worker, message, options);
  if (outcome.kind === 'unsupported') {
    worker.terminate();
    close(message);
    return onPage(project, options, outcome.reason);
  }
  return outcome.result;
}

async function onPage(project: Project, options: ExportOptions, reason: string): Promise<RunResult> {
  log(`on the page: ${reason}`);
  return { ...(await exportProject(project, options)), ranIn: 'page', pageReason: reason };
}

/** Frees the bitmaps of a message that won't be sent (or wasn't used). */
function close(m: StartMessage): void {
  for (const img of [...m.images.values(), ...m.overlayImages.values()]) img.close();
}

/** The start message: everything the export's sources would give, as data. */
async function prepare(project: Project, { settings, sources, luts }: ExportOptions): Promise<StartMessage> {
  const videos: StartMessage['videos'] = {};
  for (const c of project.clips) {
    if (c.kind === 'video') videos[c.assetId] ??= { urls: sources.videoUrls(c.assetId).map(absolute), copy: sources.copyUrl ? absolute(sources.copyUrl(c.assetId)) : null };
  }
  const images = new Map<string, ImageBitmap>();
  const overlayImages = new Map<string, ImageBitmap>();
  try {
    for (const c of project.clips) {
      if (c.kind === 'image' && !images.has(c.assetId)) images.set(c.assetId, await sources.image(c.assetId));
    }
    for (const o of project.overlays) {
      if (o.kind !== 'image' || overlayImages.has(o.assetId) || !sources.overlayImage) continue;
      // One that fails is left out of the export (as on the page).
      const img = await sources.overlayImage(o.assetId).catch((e) => log(`overlay photo ${o.assetId} left out`, e));
      if (img) overlayImages.set(o.assetId, img);
    }
  } catch (e) {
    for (const img of [...images.values(), ...overlayImages.values()]) img.close();
    throw e;
  }
  // Music: decoded here, where WebAudio is (a missing file is the export's error to report).
  const songs = new Map<string, Pcm>(sources.songs ?? []);
  if (settings.audio) {
    for (const st of project.soundtracks) {
      const key = soundtrackFileKey(st);
      const file = sources.music.get(key);
      if (file && !songs.has(key)) songs.set(key, await decodeMusic(file));
    }
  }
  return {
    type: 'start',
    project: plain(project),
    settings: { ...settings },
    videos,
    images,
    overlayImages,
    songs,
    fonts: (sources.fonts ?? []).map((f) => ({ ...f, url: absolute(f.url) })),
    luts: new Map(luts ?? []),
    requestInit: sources.requestInit && { credentials: sources.requestInit.credentials, headers: sources.requestInit.headers && Object.fromEntries(new Headers(sources.requestInit.headers)) },
  };
}

/** A URL that means the same in the worker (relative ones would resolve against its script). */
const absolute = (url: string): string => new URL(url, location.href).href;

/** Plain data for postMessage (Svelte's state proxies and other objects can't be cloned). */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

type Outcome = { kind: 'unsupported'; reason: string } | { kind: 'ran'; result: RunResult };

function inWorker(worker: Worker, start: StartMessage, { onProgress, onFallback, signal }: ExportOptions): Promise<Outcome> {
  const send = (m: ToWorker, transfer: Transferable[] = []) => worker.postMessage(m, transfer);
  return new Promise<Outcome>((resolve, reject) => {
    let started = false;
    const onAbort = () => send({ type: 'abort' });
    const finish = () => {
      signal?.removeEventListener('abort', onAbort);
      worker.onmessage = null;
      worker.onerror = null;
    };
    const fail = (e: unknown) => {
      finish();
      worker.terminate();
      reject(e);
    };
    worker.onerror = (e) => {
      // Before it started (the script didn't load): the page runs it instead.
      if (!started) {
        e.preventDefault();
        finish();
        resolve({ kind: 'unsupported', reason: `the worker failed to load (${e.message || 'error'})` });
      } else fail(new Error(`The export stopped: ${e.message || 'the worker failed'}`));
    };
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      switch (m.type) {
        case 'unsupported':
          finish();
          resolve({ kind: 'unsupported', reason: m.reason });
          break;
        case 'started':
          started = true;
          log('in a worker');
          break;
        case 'progress':
          onProgress?.(m.fraction, m.stage);
          break;
        case 'fallback':
          onFallback?.(m.codec, m.reason);
          break;
        case 'error':
          fail(m.aborted ? new DOMException('The export was stopped.', 'AbortError') : new Error(m.message));
          break;
        case 'done': {
          finish();
          let released: Promise<void> | null = null;
          // The worker holds the file's storage: it frees it, then goes.
          const release = () =>
            (released ??= new Promise<void>((done) => {
              const timer = setTimeout(done, 10_000);
              worker.onmessage = (r: MessageEvent<FromWorker>) => {
                if (r.data.type !== 'released') return;
                clearTimeout(timer);
                done();
              };
              send({ type: 'release' });
            }).finally(() => worker.terminate()));
          const { file, silent, softwareEncoder, softwareDecoders, storage } = m;
          resolve({ kind: 'ran', result: { file, silent, softwareEncoder, softwareDecoders, storage, release, ranIn: 'worker', pageReason: null } });
          break;
        }
      }
    };
    signal?.addEventListener('abort', onAbort);
    if (signal?.aborted) onAbort();
    // The bitmaps move to the worker; the sound is copied (its arrays may be a caller's).
    send(start, [...start.images.values(), ...start.overlayImages.values()]);
  });
}
