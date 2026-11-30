import { describe, expect, it } from 'vitest';
import { soundtrackEnd, soundtrackFileKey, soundtrackGainAt, soundtrackLength, soundtrackTime } from './audio.ts';
import { createProject, newClip } from './defaults.ts';
import { insertClip, removeClip, setClipsVolume } from './ops.ts';
import {
  addSoundtrack,
  moveSoundtrack,
  removeSoundtrack,
  replaceSoundtrackFile,
  snapTime,
  soundtrackAt,
  soundtrackLanes,
  splitSoundtrack,
  trimSoundtrack,
  updateSoundtrack,
} from './soundtracks.ts';
import { parseProject, toStored } from './stored.ts';
import { SECOND, type Project, type Soundtrack } from './types.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

/** A 10 s video and a 3 s photo: 13 s. */
function sample(): Project {
  let n = 0;
  const p = createProject({ assetId: A, kind: 'video', duration: 10 * SECOND, width: 1920, height: 1080 }, () => `c${++n}`);
  return insertClip(p, newClip('photo', { assetId: B, kind: 'image' }));
}
const song = { name: 'song.mp3', size: 1234, duration: 60 * SECOND };
const short = { name: 'jingle.mp3', size: 99, duration: 4 * SECOND };
const one = (p: Project, id = 's1'): Soundtrack => p.soundtracks.find((s) => s.id === id)!;

describe('adding and removing soundtracks', () => {
  it('starts with none; a song is added at a time, up to the project’s end, with a fade-out', () => {
    expect(sample().soundtracks).toEqual([]);
    const st = one(addSoundtrack(sample(), song, 3 * SECOND, 's1'));
    expect(st).toMatchObject({ id: 's1', name: 'song.mp3', size: 1234, duration: 60 * SECOND, start: 3 * SECOND, in: 0, out: 10 * SECOND, volume: 1, fadeIn: 0, fadeOut: 2 * SECOND });
  });
  it('keeps a short song whole, and a song added at the end too', () => {
    expect(one(addSoundtrack(sample(), short, 0, 's1')).out).toBe(4 * SECOND);
    expect(one(addSoundtrack(sample(), song, 13 * SECOND, 's1')).out).toBe(60 * SECOND);
  });
  it('holds several, which may overlap, and removes one', () => {
    let p = addSoundtrack(sample(), song, 0, 's1');
    p = addSoundtrack(p, short, 2 * SECOND, 's2');
    expect(p.soundtracks.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(soundtrackAt(p, 3 * SECOND)!.id).toBe('s2'); // the one on top
    expect(soundtrackAt(p, 7 * SECOND)!.id).toBe('s1');
    expect(removeSoundtrack(p, 's1').soundtracks.map((s) => s.id)).toEqual(['s2']);
    expect(removeSoundtrack(p, 'nope')).toBe(p);
  });
  it('swaps the file under a soundtrack, keeping place, volume and fades', () => {
    let p = updateSoundtrack(addSoundtrack(sample(), song, 2 * SECOND, 's1'), 's1', { volume: 0.4, fadeIn: SECOND, in: 5 * SECOND });
    p = replaceSoundtrackFile(p, 's1', short);
    expect(one(p)).toMatchObject({ name: 'jingle.mp3', start: 2 * SECOND, in: 0, out: 4 * SECOND, volume: 0.4, fadeIn: SECOND });
  });
});

describe('placing soundtracks', () => {
  const p0 = () => addSoundtrack(sample(), song, 2 * SECOND, 's1'); // 2..13 s, song 0..11 s
  it('moves in time, not before 0 or past the project’s end', () => {
    expect(one(moveSoundtrack(p0(), 's1', 5 * SECOND)).start).toBe(5 * SECOND);
    expect(one(moveSoundtrack(p0(), 's1', -SECOND)).start).toBe(0);
    expect(one(moveSoundtrack(p0(), 's1', 99 * SECOND)).start).toBeLessThan(13 * SECOND);
    expect(one(moveSoundtrack(p0(), 's1', 5 * SECOND)).in).toBe(0); // the song moves with it
  });
  it('trims the start with the song staying in place', () => {
    const st = one(trimSoundtrack(p0(), 's1', 'start', 4 * SECOND));
    expect(st).toMatchObject({ start: 4 * SECOND, in: 2 * SECOND, out: 11 * SECOND });
    expect(soundtrackTime(st, 5 * SECOND)).toBe(3 * SECOND); // as before the trim
    // Not before the song's start.
    expect(one(trimSoundtrack(trimSoundtrack(p0(), 's1', 'start', 4 * SECOND), 's1', 'start', 0))).toMatchObject({ start: 2 * SECOND, in: 0 });
  });
  it('trims the end, up to the song’s end and never under the minimum', () => {
    expect(one(trimSoundtrack(p0(), 's1', 'end', 6 * SECOND)).out).toBe(4 * SECOND);
    expect(one(trimSoundtrack(p0(), 's1', 'end', 99 * SECOND)).out).toBe(60 * SECOND);
    expect(soundtrackLength(one(trimSoundtrack(p0(), 's1', 'end', 0)))).toBe(100_000);
  });
  it('splits in two, the fades going with their ends', () => {
    const p = splitSoundtrack(updateSoundtrack(p0(), 's1', { fadeIn: SECOND }), 's1', 6 * SECOND, 's2');
    expect(one(p, 's1')).toMatchObject({ start: 2 * SECOND, in: 0, out: 4 * SECOND, fadeIn: SECOND, fadeOut: 0 });
    expect(one(p, 's2')).toMatchObject({ start: 6 * SECOND, in: 4 * SECOND, out: 11 * SECOND, fadeIn: 0, fadeOut: 2 * SECOND });
    expect(splitSoundtrack(p0(), 's1', 2 * SECOND + 50_000, 's2')).toEqual(p0());
  });
  it('slides the song under it with “start in song”, keeping its length', () => {
    const st = one(updateSoundtrack(p0(), 's1', { in: 30 * SECOND }));
    expect(st).toMatchObject({ start: 2 * SECOND, in: 30 * SECOND, out: 41 * SECOND });
    expect(one(updateSoundtrack(p0(), 's1', { in: 55 * SECOND })).out).toBe(60 * SECOND);
  });
  it('clamps volume and fades', () => {
    const st = one(updateSoundtrack(p0(), 's1', { volume: 5, fadeIn: -1, fadeOut: 99 * SECOND }));
    expect(st.volume).toBe(2);
    expect(st.fadeIn).toBe(0);
    expect(st.fadeOut).toBe(11 * SECOND);
    expect(updateSoundtrack(sample(), 'nope', { volume: 1 })).toEqual(sample());
  });
});

describe('soundtrack gain', () => {
  it('fades in from its start and out where it stops', () => {
    const p = updateSoundtrack(addSoundtrack(sample(), song, 2 * SECOND, 's1'), 's1', { volume: 0.8, fadeIn: 2 * SECOND, fadeOut: 4 * SECOND });
    const st = one(p);
    expect(soundtrackGainAt(p, st, SECOND)).toBe(0);
    expect(soundtrackGainAt(p, st, 2 * SECOND)).toBe(0);
    expect(soundtrackGainAt(p, st, 3 * SECOND)).toBeCloseTo(0.4);
    expect(soundtrackGainAt(p, st, 6 * SECOND)).toBeCloseTo(0.8);
    expect(soundtrackGainAt(p, st, 11 * SECOND)).toBeCloseTo(0.4); // 2 s before the end of 13 s
    expect(soundtrackGainAt(p, st, 13 * SECOND)).toBe(0);
  });
  it('fades out at the project’s end when the project got shorter', () => {
    let p = addSoundtrack(sample(), song, 0, 's1'); // 0..13 s
    p = removeClip(p, 'photo'); // 10 s now
    const st = one(p);
    expect(soundtrackEnd(p, st)).toBe(10 * SECOND);
    expect(soundtrackGainAt(p, st, 9 * SECOND)).toBeCloseTo(0.5);
    expect(soundtrackGainAt(p, st, 11 * SECOND)).toBe(0);
  });
  it('sets the original sound of every video clip', () => {
    const p = setClipsVolume(sample(), 0.3);
    expect(p.clips[0]!.audio.volume).toBe(0.3);
    expect(p.clips[1]!.audio.volume).toBe(1); // the photo has no sound
  });
  it('tells files apart by name and size', () => {
    expect(soundtrackFileKey(song)).toBe(soundtrackFileKey({ ...song }));
    expect(soundtrackFileKey(song)).not.toBe(soundtrackFileKey({ ...song, size: 1 }));
  });
});

describe('lanes and snapping', () => {
  const st = (id: string, start: number, len: number): Soundtrack => ({ id, name: id, size: 1, duration: 99 * SECOND, start: start * SECOND, in: 0, out: len * SECOND, volume: 1, fadeIn: 0, fadeOut: 0 });
  it('puts overlapping soundtracks on separate lanes', () => {
    const lanes = soundtrackLanes([st('a', 0, 5), st('b', 3, 5), st('c', 6, 2), st('d', 4, 1)]);
    expect([...lanes]).toEqual([['a', 0], ['b', 1], ['c', 0], ['d', 2]]);
  });
  it('keeps the others in their lanes while one is dragged over them', () => {
    const before = soundtrackLanes([st('a', 0, 5), st('b', 10, 5)]);
    expect([...before.values()]).toEqual([0, 0]);
    const during = soundtrackLanes([st('a', 8, 5), st('b', 10, 5)], before, 'a');
    expect(during.get('b')).toBe(0);
    expect(during.get('a')).toBe(1);
  });
  it('snaps to the nearest target in reach', () => {
    expect(snapTime(1_040_000, [0, 1_000_000, 1_100_000], 80_000)).toBe(1_000_000);
    expect(snapTime(1_500_000, [0, 1_000_000], 80_000)).toBe(1_500_000);
  });
});

describe('stored soundtracks', () => {
  it('are stored and read back', () => {
    const p = updateSoundtrack(addSoundtrack(addSoundtrack(sample(), song, SECOND, 's1'), short, 0, 's2'), 's1', { volume: 0.5 });
    expect(parseProject(toStored(p))).toEqual(p);
  });
  it('are missing in older projects, and broken ones are dropped', () => {
    const old = toStored(sample());
    delete old.soundtracks;
    expect(parseProject(old)!.soundtracks).toEqual([]);
    expect(parseProject({ ...toStored(sample()), soundtracks: [{ name: '', duration: 5 }] })!.soundtracks).toEqual([]);
  });
  it('take over the single soundtrack of older projects, playing from 0 to the project’s end', () => {
    const old = toStored(sample());
    delete old.soundtracks;
    old.soundtrack = { name: 'song.mp3', size: 1234, duration: 60 * SECOND, in: 5 * SECOND, volume: 0.5, fadeIn: SECOND, fadeOut: 2 * SECOND };
    const [st] = parseProject(old)!.soundtracks;
    expect(st).toMatchObject({ name: 'song.mp3', start: 0, in: 5 * SECOND, out: 18 * SECOND, volume: 0.5, fadeIn: SECOND, fadeOut: 2 * SECOND });
  });
});
