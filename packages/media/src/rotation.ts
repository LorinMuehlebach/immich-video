// A video file's rotation (the turn players apply to show it upright), read from its container
// with a few range requests. Its own entry, loaded only where the preview needs it (Firefox:
// see `videoRotationIgnored` in @immich-video/render).
import { ALL_FORMATS, Input, UrlSource } from 'mediabunny';
import type { Rotation } from '@immich-video/timeline';

/** Clockwise quarter turns of the first video track of `url`; 0 when it has none or can't be read. */
export async function videoRotation(url: string, requestInit?: RequestInit): Promise<Rotation> {
  const input = new Input({ source: new UrlSource(url, { requestInit }), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    const r = track ? await track.getRotation() : 0;
    return ([0, 90, 180, 270] as const).includes(r as Rotation) ? (r as Rotation) : 0;
  } catch {
    return 0;
  } finally {
    input.dispose();
  }
}
