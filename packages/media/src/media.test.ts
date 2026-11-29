import { describe, expect, it } from 'vitest';
import { aacLcAudioSpecificConfig, isValidAacConfig } from './aac.ts';
import { AAC_CODEC, H264_CODEC, HEVC_CODEC, OPUS_CODEC, chooseExport, type Capabilities } from './capabilities.ts';

describe('aacLcAudioSpecificConfig', () => {
  it('matches the well-known configs', () => {
    expect([...aacLcAudioSpecificConfig(48000, 2)]).toEqual([0x11, 0x90]);
    expect([...aacLcAudioSpecificConfig(44100, 2)]).toEqual([0x12, 0x10]);
    expect([...aacLcAudioSpecificConfig(44100, 1)]).toEqual([0x12, 0x08]);
  });
  it('rejects odd rates and channel counts', () => {
    expect(() => aacLcAudioSpecificConfig(47000, 2)).toThrow();
    expect(() => aacLcAudioSpecificConfig(48000, 0)).toThrow();
  });
  it('checks an encoder’s description', () => {
    expect(isValidAacConfig(new Uint8Array([0x11, 0x90]), 48000, 2)).toBe(true);
    expect(isValidAacConfig(new Uint8Array([0x11, 0x90, 0x56, 0xe5]).buffer, 48000, 2)).toBe(true);
    expect(isValidAacConfig(new Uint8Array([0x12, 0x10]), 48000, 2)).toBe(false);
    expect(isValidAacConfig(undefined, 48000, 2)).toBe(false);
  });
});

const caps = (over: Partial<Capabilities> = {}): Capabilities => ({
  webCodecs: true,
  videoEncode: { h264: true, hevc: true },
  videoDecode: { h264: true, hevc: true },
  audioEncode: { aac: true, opus: true },
  offscreenWebgl2: true,
  videoFrameCallback: true,
  ...over,
});

describe('chooseExport', () => {
  it('prefers H.264 + AAC', () => {
    expect(chooseExport(caps())).toEqual({ video: { codec: H264_CODEC, label: 'H.264' }, audio: { codec: AAC_CODEC, label: 'AAC' } });
  });
  it('uses HEVC when asked and available, or when it is all there is', () => {
    expect(chooseExport(caps(), true)!.video.codec).toBe(HEVC_CODEC);
    expect(chooseExport(caps({ videoEncode: { h264: false, hevc: true } }))!.video.codec).toBe(HEVC_CODEC);
  });
  it('falls back to Opus, then to no sound', () => {
    expect(chooseExport(caps({ audioEncode: { aac: false, opus: true } }))!.audio!.codec).toBe(OPUS_CODEC);
    expect(chooseExport(caps({ audioEncode: { aac: false, opus: false } }))!.audio).toBeNull();
  });
  it('is null without a video encoder', () => {
    expect(chooseExport(caps({ webCodecs: false, videoEncode: { h264: false, hevc: false } }))).toBeNull();
  });
});
