// The messages between the page (export-run.ts) and the export worker (export-worker.ts). Only
// data crosses: the page resolves what the export's sources would fetch or decode there.
import type { OverlayFontFile } from '@immich-video/render';
import type { CubeLut, Project } from '@immich-video/timeline';
import type { ExportStage } from './export.ts';
import type { Pcm } from './mix.ts';
import type { ExportSettings } from './settings.ts';

export interface StartMessage {
  type: 'start';
  project: Project;
  settings: ExportSettings;
  /** Per video asset: the URLs to try, best first, and the quicker copy's. */
  videos: Record<string, { urls: string[]; copy: string | null }>;
  /** Photo clips' pictures and image overlays' photos, by asset (transferred). */
  images: Map<string, ImageBitmap>;
  overlayImages: Map<string, ImageBitmap>;
  songs: Map<string, Pcm>;
  fonts: readonly OverlayFontFile[];
  luts: Map<string, CubeLut>;
  requestInit: RequestInit | undefined;
}

export type ToWorker = StartMessage | { type: 'abort' } | { type: 'release' };

export type FromWorker =
  /** The worker can't run this export (the page runs it instead). */
  | { type: 'unsupported'; reason: string }
  | { type: 'started' }
  | { type: 'progress'; fraction: number; stage: ExportStage }
  | { type: 'fallback'; codec: 'decoder' | 'encoder'; reason: string }
  | {
      type: 'done';
      file: Blob;
      silent: boolean;
      softwareEncoder: string | null;
      softwareDecoders: string[];
      storage: 'disk' | 'memory';
    }
  | { type: 'error'; message: string; aborted: boolean }
  | { type: 'released' };
