// What this browser can do for export, asked once per page. WebCodecs answers per codec string
// and size, and the answers differ a lot between devices (hardware encoders, iOS versions), so
// nothing is assumed from the user agent.

export interface Capabilities {
  /** VideoEncoder, VideoDecoder, AudioEncoder, AudioDecoder and VideoFrame all exist. */
  webCodecs: boolean;
  videoEncode: { h264: boolean; hevc: boolean };
  videoDecode: { h264: boolean; hevc: boolean };
  audioEncode: { aac: boolean; opus: boolean };
  /** WebGL2 on an OffscreenCanvas (rendering inside a worker). */
  offscreenWebgl2: boolean;
  /** requestVideoFrameCallback, for the preview. */
  videoFrameCallback: boolean;
}

// H.264 High profile, level 5.1 (up to 4K 30); HEVC Main, level 5.1.
export const H264_CODEC = 'avc1.640033';
export const HEVC_CODEC = 'hvc1.1.6.L153.B0';
export const AAC_CODEC = 'mp4a.40.2';
export const OPUS_CODEC = 'opus';

type Probe = () => Promise<boolean>;

async function safely(probe: Probe): Promise<boolean> {
  try {
    return await probe();
  } catch {
    return false;
  }
}

function videoEncodeSupported(codec: string, width: number, height: number): Probe {
  return async () =>
    !!(
      await VideoEncoder.isConfigSupported({ codec, width, height, bitrate: 10_000_000, framerate: 30, hardwareAcceleration: 'no-preference' })
    ).supported;
}

function videoDecodeSupported(codec: string, width: number, height: number): Probe {
  return async () => !!(await VideoDecoder.isConfigSupported({ codec, codedWidth: width, codedHeight: height })).supported;
}

function audioEncodeSupported(codec: string): Probe {
  return async () => !!(await AudioEncoder.isConfigSupported({ codec, sampleRate: 48_000, numberOfChannels: 2, bitrate: 192_000 })).supported;
}

function hasOffscreenWebgl2(): boolean {
  try {
    return typeof OffscreenCanvas !== 'undefined' && !!new OffscreenCanvas(1, 1).getContext('webgl2');
  } catch {
    return false;
  }
}

/** Probes the browser at 1080p (the usual export size). */
export async function probeCapabilities(width = 1920, height = 1080): Promise<Capabilities> {
  const g = globalThis as Record<string, unknown>;
  const webCodecs = ['VideoEncoder', 'VideoDecoder', 'AudioEncoder', 'AudioDecoder', 'VideoFrame'].every((n) => typeof g[n] === 'function');
  const hasVideo = typeof g.VideoEncoder === 'function' && typeof g.VideoDecoder === 'function';
  const hasAudio = typeof g.AudioEncoder === 'function';
  const [h264, hevc, h264Dec, hevcDec, aac, opus] = await Promise.all([
    hasVideo ? safely(videoEncodeSupported(H264_CODEC, width, height)) : false,
    hasVideo ? safely(videoEncodeSupported(HEVC_CODEC, width, height)) : false,
    hasVideo ? safely(videoDecodeSupported(H264_CODEC, width, height)) : false,
    hasVideo ? safely(videoDecodeSupported(HEVC_CODEC, width, height)) : false,
    hasAudio ? safely(audioEncodeSupported(AAC_CODEC)) : false,
    hasAudio ? safely(audioEncodeSupported(OPUS_CODEC)) : false,
  ]);
  return {
    webCodecs,
    videoEncode: { h264, hevc },
    videoDecode: { h264: h264Dec, hevc: hevcDec },
    audioEncode: { aac, opus },
    offscreenWebgl2: hasOffscreenWebgl2(),
    videoFrameCallback: typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype,
  };
}

export interface ExportPlan {
  video: { codec: string; label: 'H.264' | 'HEVC' };
  /** null: export without sound (no audio encoder; the editor says so). */
  audio: { codec: string; label: 'AAC' | 'Opus' } | null;
}

/**
 * Codecs for an MP4 export: H.264 + AAC plays everywhere, so it comes first; HEVC only when asked
 * for (smaller files, not every player). Null when this browser can't export at all.
 */
export function chooseExport(caps: Capabilities, preferHevc = false): ExportPlan | null {
  const video =
    preferHevc && caps.videoEncode.hevc
      ? ({ codec: HEVC_CODEC, label: 'HEVC' } as const)
      : caps.videoEncode.h264
        ? ({ codec: H264_CODEC, label: 'H.264' } as const)
        : caps.videoEncode.hevc
          ? ({ codec: HEVC_CODEC, label: 'HEVC' } as const)
          : null;
  if (!video) return null;
  const audio = caps.audioEncode.aac
    ? ({ codec: AAC_CODEC, label: 'AAC' } as const)
    : caps.audioEncode.opus
      ? ({ codec: OPUS_CODEC, label: 'Opus' } as const)
      : null;
  return { video, audio };
}
