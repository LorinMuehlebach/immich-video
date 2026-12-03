// The export, in a worker: the page stays responsive while it renders, and the render isn't
// held up by the page's own work. The page (export-run.ts) sends the project and what the
// sources need as data; this runs exportProject and sends back the progress and the file.
/// <reference lib="webworker" />
import { exportProject, type ExportResult } from './export.ts';
import type { FromWorker, StartMessage, ToWorker } from './export-protocol.ts';

declare const self: DedicatedWorkerGlobalScope;

const send = (m: FromWorker, transfer: Transferable[] = []) => self.postMessage(m, transfer);

/** Why this worker can't run `project`'s export, or null when it can. */
function unsupported(start: StartMessage): string | null {
  if (typeof OffscreenCanvas === 'undefined') return 'no OffscreenCanvas in workers';
  if (typeof VideoEncoder === 'undefined') return 'no WebCodecs in workers';
  if (!new OffscreenCanvas(1, 1).getContext('webgl2')) return 'no WebGL 2 in workers';
  if (start.project.overlays.some((o) => o.kind === 'text')) {
    // Text is drawn with the overlay fonts, loaded here through the worker's own font set.
    if (typeof FontFace === 'undefined' || !('fonts' in self)) return 'no fonts in workers';
    if (!new OffscreenCanvas(1, 1).getContext('2d')) return 'no 2D canvas in workers';
  }
  return null;
}

let controller: AbortController | null = null;
let result: ExportResult | null = null;

async function start(m: StartMessage): Promise<void> {
  const reason = unsupported(m);
  if (reason) {
    for (const img of [...m.images.values(), ...m.overlayImages.values()]) img.close();
    send({ type: 'unsupported', reason });
    return;
  }
  send({ type: 'started' });
  controller = new AbortController();
  try {
    result = await exportProject(m.project, {
      settings: m.settings,
      signal: controller.signal,
      luts: m.luts,
      sources: {
        videoUrls: (id) => m.videos[id]?.urls ?? [],
        // Only when the page gave copies (each video has one, or none has).
        copyUrl: Object.values(m.videos).some((v) => v.copy) ? (id) => m.videos[id]?.copy ?? m.videos[id]?.urls[0] ?? '' : undefined,
        image: async (id) => {
          const img = m.images.get(id);
          if (!img) throw new Error('A photo of the project couldn’t be loaded.');
          return img;
        },
        overlayImage: async (id) => {
          const img = m.overlayImages.get(id);
          if (!img) throw new Error('not loaded');
          return img;
        },
        music: new Map(),
        songs: m.songs,
        fonts: m.fonts,
        requestInit: m.requestInit,
      },
      onProgress: (fraction, stage) => send({ type: 'progress', fraction, stage }),
      onFallback: (codec, reason) => send({ type: 'fallback', codec, reason }),
    });
    const { file, silent, softwareEncoder, softwareDecoders, storage } = result;
    send({ type: 'done', file, silent, softwareEncoder, softwareDecoders, storage });
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === 'AbortError';
    send({ type: 'error', message: e instanceof Error ? e.message : String(e), aborted });
  }
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'start') void start(m);
  else if (m.type === 'abort') controller?.abort();
  else if (m.type === 'release') {
    void (result?.release() ?? Promise.resolve()).finally(() => send({ type: 'released' }));
  }
};
