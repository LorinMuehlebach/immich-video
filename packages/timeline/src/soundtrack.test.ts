import { describe, expect, it } from 'vitest';
import { soundtrackGainAt, soundtrackLength, soundtrackTime } from './audio.ts';
import { createProject, newClip } from './defaults.ts';
import { insertClip, removeSoundtrack, setClipsVolume, setSoundtrack, updateSoundtrack } from './ops.ts';
import { parseProject, toStored } from './stored.ts';
import { SECOND, type Project } from './types.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

/** A 10 s video and a 3 s photo: 13 s. */
function sample(): Project {
  let n = 0;
  const p = createProject({ assetId: A, kind: 'video', duration: 10 * SECOND, width: 1920, height: 1080 }, () => `c${++n}`);
  return insertClip(p, newClip('photo', { assetId: B, kind: 'image' }));
}
const song = { name: 'song.mp3', size: 1234, duration: 60 * SECOND };

describe('soundtrack', () => {
  it('starts with none, and is added with a fade-out', () => {
    expect(sample().soundtrack).toBeNull();
    const st = setSoundtrack(sample(), song).soundtrack!;
    expect(st).toMatchObject({ name: 'song.mp3', size: 1234, duration: 60 * SECOND, in: 0, volume: 1, fadeIn: 0, fadeOut: 2 * SECOND });
  });
  it('keeps volume and fades when the song is replaced', () => {
    const p = updateSoundtrack(setSoundtrack(sample(), song), { volume: 0.4, fadeIn: SECOND, in: 5 * SECOND });
    const st = setSoundtrack(p, { name: 'other.m4a', size: 9, duration: 30 * SECOND }).soundtrack!;
    expect(st).toMatchObject({ name: 'other.m4a', in: 0, volume: 0.4, fadeIn: SECOND });
    expect(removeSoundtrack(p).soundtrack).toBeNull();
  });
  it('plays until the project ends, or the song does', () => {
    const p = setSoundtrack(sample(), song);
    expect(soundtrackLength(p)).toBe(13 * SECOND);
    expect(soundtrackLength(updateSoundtrack(p, { in: 55 * SECOND }))).toBe(5 * SECOND);
    expect(soundtrackTime(updateSoundtrack(p, { in: 5 * SECOND }).soundtrack!, 2 * SECOND)).toBe(7 * SECOND);
  });
  it('fades in at the start and out where the music stops', () => {
    const p = updateSoundtrack(setSoundtrack(sample(), song), { volume: 0.8, fadeIn: 2 * SECOND, fadeOut: 4 * SECOND });
    expect(soundtrackGainAt(p, 0)).toBe(0);
    expect(soundtrackGainAt(p, SECOND)).toBeCloseTo(0.4);
    expect(soundtrackGainAt(p, 5 * SECOND)).toBeCloseTo(0.8);
    expect(soundtrackGainAt(p, 11 * SECOND)).toBeCloseTo(0.4); // 2 s before the end of 13 s
    expect(soundtrackGainAt(p, 13 * SECOND)).toBe(0);
    expect(soundtrackGainAt(p, 14 * SECOND)).toBe(0);
    expect(soundtrackGainAt(sample(), SECOND)).toBe(0);
  });
  it('clamps changes', () => {
    const st = updateSoundtrack(setSoundtrack(sample(), song), { in: 99 * 60 * SECOND, volume: 5, fadeIn: -1 }).soundtrack!;
    expect(st.in).toBeLessThan(60 * SECOND);
    expect(st.volume).toBe(2);
    expect(st.fadeIn).toBe(0);
    expect(updateSoundtrack(sample(), { volume: 1 }).soundtrack).toBeNull();
  });
  it('sets the original sound of every video clip', () => {
    const p = setClipsVolume(sample(), 0.3);
    expect(p.clips[0]!.audio.volume).toBe(0.3);
    expect(p.clips[1]!.audio.volume).toBe(1); // the photo has no sound
  });
  it('is stored and read back, and missing in older projects', () => {
    const p = updateSoundtrack(setSoundtrack(sample(), song), { volume: 0.5 });
    expect(parseProject(toStored(p))).toEqual(p);
    const old = toStored(sample());
    delete old.soundtrack;
    expect(parseProject(old)!.soundtrack).toBeNull();
    expect(parseProject({ ...toStored(p), soundtrack: { name: '', duration: 5 } })!.soundtrack).toBeNull();
  });
});
