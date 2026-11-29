// The AAC "AudioSpecificConfig" (ISO 14496-3, 1.6.2.1) that goes into the MP4's esds box.
//
// Safari's AudioEncoder has been reported to hand out a wrong decoderConfig.description for AAC
// (WebKit bug 302253), which gives files that won't play. The config for AAC-LC is two bytes
// derived from the sample rate and channel count, so the exporter writes its own.

const SAMPLE_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350] as const;

/** AAC-LC AudioSpecificConfig for `sampleRate` and `channels` (1..7). */
export function aacLcAudioSpecificConfig(sampleRate: number, channels: number): Uint8Array {
  const objectType = 2; // AAC LC
  const index = SAMPLE_RATES.indexOf(sampleRate as (typeof SAMPLE_RATES)[number]);
  if (index < 0) throw new Error(`AAC: unsupported sample rate ${sampleRate}`);
  if (!Number.isInteger(channels) || channels < 1 || channels > 7) throw new Error(`AAC: unsupported channel count ${channels}`);
  // 5 bits object type, 4 bits frequency index, 4 bits channel configuration, 3 bits zero.
  const bits = (objectType << 11) | (index << 7) | (channels << 3);
  return new Uint8Array([bits >> 8, bits & 0xff]);
}

/** Whether `description` is a plausible AAC-LC config for these settings (else replace it). */
export function isValidAacConfig(description: BufferSource | undefined, sampleRate: number, channels: number): boolean {
  if (!description) return false;
  const bytes = ArrayBuffer.isView(description)
    ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
    : new Uint8Array(description);
  if (bytes.length < 2) return false;
  let expected: Uint8Array;
  try {
    expected = aacLcAudioSpecificConfig(sampleRate, channels);
  } catch {
    return false;
  }
  return bytes[0] === expected[0] && bytes[1] === expected[1];
}
