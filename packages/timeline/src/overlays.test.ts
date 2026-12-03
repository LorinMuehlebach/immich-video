import { describe, expect, it } from 'vitest';
import { createProject, MIN_CLIP, newClip } from './defaults.ts';
import { insertClip, removeClip } from './ops.ts';
import {
  addImageOverlay,
  freeY,
  addTextOverlay,
  arrangeOverlay,
  duplicateOverlay,
  followProjectEnd,
  moveOverlay,
  overlayAssetIds,
  overlayLanes,
  overlayStateAt,
  overlaysAt,
  parseOverlay,
  POP_FROM,
  removeOverlay,
  SLIDE_DISTANCE,
  splitOverlay,
  trimOverlay,
  updateOverlay,
} from './overlays.ts';
import { parseProject, toStored } from './stored.ts';
import { SECOND, type Overlay, type Project, type TextOverlay } from './types.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

/** A 10 s video and a 3 s photo: 13 s. */
function sample(): Project {
  let n = 0;
  const p = createProject({ assetId: A, kind: 'video', duration: 10 * SECOND, width: 1920, height: 1080 }, () => `c${++n}`);
  return insertClip(p, newClip('photo', { assetId: B, kind: 'image' }));
}
const one = (p: Project, id = 'o1'): Overlay => p.overlays.find((o) => o.id === id)!;
const text = (p: Project, id = 'o1') => one(p, id) as TextOverlay;
const logo = { assetId: C, width: 800, height: 400 };
/** A text or the logo for 3 s from `t` (most tests place them so). */
const addText = (p: Project, t: number, id: string, words?: string) => addTextOverlay(p, id, words, { start: t, end: t + 3 * SECOND });
const addLogo = (p: Project, t: number, id: string) => addImageOverlay(p, logo, id, { start: t, end: t + 3 * SECOND });

describe('adding overlays', () => {
  it('starts with none; a text goes in the middle over the whole video, with fades', () => {
    expect(sample().overlays).toEqual([]);
    expect(text(addTextOverlay(sample(), 'o1', 'Hello'))).toMatchObject({
      kind: 'text',
      text: 'Hello',
      start: 0,
      end: 13 * SECOND,
      x: 0.5,
      y: 0.5,
      in: { kind: 'fade' },
      out: { kind: 'fade' },
    });
    expect(one(addImageOverlay(sample(), logo, 'o1'))).toMatchObject({ start: 0, end: 13 * SECOND });
  });
  it('takes a span within the project', () => {
    expect(one(addText(sample(), 2 * SECOND, 'o1'))).toMatchObject({ start: 2 * SECOND, end: 5 * SECOND });
    expect(one(addText(sample(), 12 * SECOND, 'o1'))).toMatchObject({ start: 12 * SECOND, end: 13 * SECOND });
    expect(one(addText(sample(), 99 * SECOND, 'o1'))).toMatchObject({ start: 13 * SECOND - MIN_CLIP, end: 13 * SECOND });
  });
  it('adds an image with its size, on top', () => {
    const p = addLogo(addText(sample(), 0, 'o1'), 0, 'o2');
    expect(p.overlays.map((o) => o.id)).toEqual(['o1', 'o2']);
    expect(one(p, 'o2')).toMatchObject({ kind: 'image', assetId: C, width: 800, height: 400 });
    expect(overlayAssetIds(p)).toEqual([C]);
  });
  it('puts a new text where no other shows at that time', () => {
    let p = addText(sample(), 0, 'o1');
    p = addText(p, SECOND, 'o2');
    p = addText(p, SECOND, 'o3');
    expect(p.overlays.map((o) => o.y)).toEqual([0.5, 0.62, 0.38]);
    // Later, where nothing shows, the middle again.
    expect(one(addText(p, 8 * SECOND, 'o4'), 'o4').y).toBe(0.5);
    expect(freeY(p, 9 * SECOND, 10 * SECOND)).toBe(0.5);
  });
  it('removes one', () => {
    const p = addText(sample(), 0, 'o1');
    expect(removeOverlay(p, 'o1').overlays).toEqual([]);
    expect(removeOverlay(p, 'nope')).toBe(p);
  });
});

describe('changing overlays', () => {
  const p0 = () => addText(sample(), 2 * SECOND, 'o1'); // 2..5 s
  it('updates settings, clamped, and ignores the other kind’s and time', () => {
    const p = updateOverlay(p0(), 'o1', { text: 'Hi', size: 9, x: -1, color: '#FF0000', opacity: 2, rotate: 270, assetId: C, start: 0 } as never);
    expect(text(p)).toMatchObject({ text: 'Hi', size: 2, x: 0, color: '#ff0000', opacity: 1, rotate: -90, start: 2 * SECOND });
    expect('assetId' in one(p)).toBe(false);
    expect(text(updateOverlay(p0(), 'o1', { color: 'red', style: 'neon' as never })).color).toBe('#ffffff');
  });
  it('keeps the animations inside its length', () => {
    let p = updateOverlay(p0(), 'o1', { in: { kind: 'pop', duration: 2 * SECOND }, out: { kind: 'slide', duration: 2 * SECOND } });
    expect(one(p).in.duration).toBe(2 * SECOND);
    expect(one(p).out.duration).toBe(SECOND);
    p = updateOverlay(p0(), 'o1', { in: { kind: 'none', duration: SECOND } });
    expect(one(p).in.duration).toBe(0);
  });
  it('moves, keeping its length, not before 0 or past the end', () => {
    expect(one(moveOverlay(p0(), 'o1', 7 * SECOND))).toMatchObject({ start: 7 * SECOND, end: 10 * SECOND });
    expect(one(moveOverlay(p0(), 'o1', -SECOND)).start).toBe(0);
    expect(one(moveOverlay(p0(), 'o1', 99 * SECOND)).start).toBe(13 * SECOND - MIN_CLIP);
  });
  it('trims either edge, up to the project’s end, never under the minimum', () => {
    expect(one(trimOverlay(p0(), 'o1', 'start', SECOND))).toMatchObject({ start: SECOND, end: 5 * SECOND });
    expect(one(trimOverlay(p0(), 'o1', 'start', 9 * SECOND))).toMatchObject({ start: 5 * SECOND - MIN_CLIP });
    expect(one(trimOverlay(p0(), 'o1', 'end', 99 * SECOND)).end).toBe(13 * SECOND);
    expect(one(trimOverlay(p0(), 'o1', 'end', 0)).end).toBe(2 * SECOND + MIN_CLIP);
  });
  it('splits in two, the in animation on the first, the out on the second', () => {
    const p = splitOverlay(p0(), 'o1', 3 * SECOND, 'o2');
    expect(p.overlays.map((o) => [o.id, o.start, o.end, o.in.kind, o.out.kind])).toEqual([
      ['o1', 2 * SECOND, 3 * SECOND, 'fade', 'none'],
      ['o2', 3 * SECOND, 5 * SECOND, 'none', 'fade'],
    ]);
    const q = p0();
    expect(splitOverlay(q, 'o1', 2 * SECOND + 1, 'o2')).toBe(q); // too close to the start
  });
  it('duplicates right above, nudged, and arranges front and back', () => {
    let p = addText(addText(p0(), 0, 'o2'), 0, 'o3');
    p = duplicateOverlay(p, 'o1', 'd');
    expect(p.overlays.map((o) => o.id)).toEqual(['o1', 'd', 'o2', 'o3']);
    expect(one(p, 'd')).toMatchObject({ x: 0.53, y: 0.53, start: 2 * SECOND });
    expect(arrangeOverlay(p, 'o1', 'front').overlays.map((o) => o.id)).toEqual(['d', 'o2', 'o3', 'o1']);
    expect(arrangeOverlay(p, 'o3', 'back').overlays.map((o) => o.id)).toEqual(['o3', 'o1', 'd', 'o2']);
    expect(arrangeOverlay(p, 'o1', 'back')).toBe(p);
  });
  it('leaves the original alone', () => {
    const p = p0();
    updateOverlay(p, 'o1', { text: 'changed' });
    expect(text(p).text).toBe('Text');
  });
});

describe('animation', () => {
  const at = (o: Overlay, t: number) => overlayStateAt(o, t);
  const base = () => one(updateOverlay(addText(sample(), 0, 'o1'), 'o1', { in: { kind: 'none', duration: 0 }, out: { kind: 'none', duration: 0 }, opacity: 0.8 }));
  const withIn = (kind: 'fade' | 'pop' | 'slide') => ({ ...base(), in: { kind, duration: SECOND } });

  it('shows only within [start, end), at its own opacity', () => {
    const o = base();
    expect(at(o, -1)).toBeNull();
    expect(at(o, 3 * SECOND)).toBeNull();
    expect(at(o, SECOND)).toEqual({ opacity: 0.8, dy: 0, scale: 1 });
  });
  it('fades in and out', () => {
    const o = { ...withIn('fade'), out: { kind: 'fade' as const, duration: SECOND } };
    expect(at(o, 0)!.opacity).toBe(0);
    expect(at(o, SECOND / 2)!.opacity).toBeCloseTo(0.8 * (1 - 0.5 ** 3));
    expect(at(o, 1.5 * SECOND)!.opacity).toBe(0.8);
    expect(at(o, 3 * SECOND - 1)!.opacity).toBeLessThan(0.01);
  });
  it('slides up from below', () => {
    expect(at(withIn('slide'), 0)!.dy).toBeCloseTo(SLIDE_DISTANCE);
    expect(at(withIn('slide'), SECOND)!.dy).toBe(0);
  });
  it('pops from small, overshooting a little', () => {
    expect(at(withIn('pop'), 0)!.scale).toBeCloseTo(POP_FROM);
    expect(at(withIn('pop'), 0.8 * SECOND)!.scale).toBeGreaterThan(1);
    expect(at(withIn('pop'), SECOND)!.scale).toBe(1);
  });
  it('lists what shows at a time, bottom first, leaving out invisible ones', () => {
    let p = addText(sample(), 0, 'o1');
    p = addText(p, SECOND, 'o2');
    p = addText(p, 6 * SECOND, 'o3');
    expect(overlaysAt(p, 2 * SECOND).map((x) => x.overlay.id)).toEqual(['o1', 'o2']);
    expect(overlaysAt(p, 0).map((x) => x.overlay.id)).toEqual([]); // o1 fades in from 0
  });
});

describe('lanes', () => {
  it('puts overlapping overlays on separate lanes', () => {
    let p = addText(sample(), 0, 'o1');
    p = addText(p, SECOND, 'o2');
    p = addText(p, 5 * SECOND, 'o3');
    expect([...overlayLanes(p.overlays)]).toEqual([['o1', 0], ['o2', 1], ['o3', 0]]);
  });
});

describe('stored overlays', () => {
  it('are stored and read back', () => {
    const p = addLogo(addText(sample(), SECOND, 'o1', 'Line 1\nLine 2'), 0, 'o2');
    expect(parseProject(toStored(p))).toEqual(p);
  });
  it('are empty in older projects', () => {
    const stored = toStored(sample());
    delete stored.overlays;
    expect(parseProject(stored)!.overlays).toEqual([]);
  });
  it('drop broken ones and repeated ids, and clamp the rest', () => {
    const good = toStored(addText(sample(), 0, 'o1')).overlays as unknown[];
    const stored = {
      ...toStored(sample()),
      overlays: [...good, ...good, { id: 'x', kind: 'video' }, { id: 'y', kind: 'image', assetId: 'nope' }, { id: 'z', kind: 'text', end: -5, text: 7, font: 'comic' }],
    };
    const p = parseProject(stored)!;
    expect(p.overlays.map((o) => o.id)).toEqual(['o1', 'z']);
    expect(text(p, 'z')).toMatchObject({ start: 0, end: MIN_CLIP, text: '', font: 'sans' });
  });
  it('need an id', () => {
    expect(parseOverlay({ kind: 'text' })).toBeNull();
  });
});

describe('following the end of the video', () => {
  const longer = (p: Project) => insertClip(p, newClip('more', { assetId: B, kind: 'image' }));
  it('keeps an overlay over the whole video when clips are added or removed', () => {
    const p = addTextOverlay(sample(), 'o1');
    const grown = longer(p);
    expect(one(followProjectEnd(p, grown)).end).toBe(16 * SECOND);
    const shrunk = removeClip(p, 'photo');
    expect(one(followProjectEnd(p, shrunk))).toMatchObject({ start: 0, end: 10 * SECOND });
  });
  it('leaves overlays that end earlier, and ones the edit moved itself', () => {
    const p = addText(sample(), 2 * SECOND, 'o1');
    const grown = longer(p);
    expect(followProjectEnd(p, grown)).toBe(grown);
    const q = addTextOverlay(sample(), 'o2');
    const both = trimOverlay(longer(q), 'o2', 'end', 5 * SECOND);
    expect(one(followProjectEnd(q, both), 'o2').end).toBe(5 * SECOND);
  });
  it('never makes one shorter than MIN_CLIP', () => {
    const p = addText(sample(), 12 * SECOND, 'o1');
    expect(one(p).end).toBe(13 * SECOND);
    expect(one(followProjectEnd(p, removeClip(p, 'photo')))).toMatchObject({ start: 12 * SECOND, end: 12 * SECOND + MIN_CLIP });
  });
  it('changes nothing when the length stays', () => {
    const p = addTextOverlay(sample(), 'o1');
    const moved = moveOverlay(p, 'o1', SECOND);
    expect(followProjectEnd(p, moved)).toBe(moved);
  });
});

describe('a new photo', () => {
  it('goes where no other overlay shows', () => {
    const p = addImageOverlay(addTextOverlay(sample(), 'o1'), logo, 'o2');
    expect(one(p, 'o2').y).not.toBe(0.5);
  });
});
