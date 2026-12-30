import { describe, expect, it } from 'vitest';
import { createProject, insertClip, newClip, SECOND } from '@immich-video/timeline';
import { clearDraft, draftDiffers, pruneDrafts, readDraft, writeDraft } from './draft.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

/** localStorage, in memory. */
function memory(fail = false) {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (fail) throw new DOMException('full', 'QuotaExceededError');
      m.set(k, v);
    },
    removeItem: (k: string) => void m.delete(k),
    map: m,
  };
}

function project() {
  let n = 0;
  return createProject({ assetId: A, kind: 'video', duration: 8 * SECOND, width: 1920, height: 1080 }, () => `c${++n}`);
}

describe('draft', () => {
  it('round-trips the project, its time and the revision it was based on', () => {
    const s = memory();
    const p = project();
    expect(writeDraft(s, p, 'r1', 1000)).toBe(true);
    expect(readDraft(s, A)).toEqual({ project: p, at: 1000, base: 'r1' });
    expect(readDraft(s, B)).toBeNull();
    clearDraft(s, A);
    expect(readDraft(s, A)).toBeNull();
  });

  it('survives a full or missing storage', () => {
    expect(writeDraft(memory(true), project(), null)).toBe(false);
    const s = memory();
    s.map.set('immich-video.draft.' + A, '{not json');
    expect(readDraft(s, A)).toBeNull();
  });

  it('tells whether there is anything to restore', () => {
    const p = project();
    const s = memory();
    writeDraft(s, p, null);
    expect(draftDiffers(readDraft(s, A)!, p)).toBe(false);
    const more = insertClip(p, newClip('x', { assetId: B, kind: 'image' }));
    expect(draftDiffers(readDraft(s, A)!, more)).toBe(true);
  });

  it('drops old and broken drafts, and leaves other keys alone', () => {
    const s = memory();
    const day = 24 * 3600 * 1000;
    writeDraft(s, project(), null, 0);
    s.map.set('immich-video.draft.' + B, 'broken');
    s.map.set('other', 'x');
    pruneDrafts(s, 40 * day);
    expect([...s.map.keys()]).toEqual(['other']);
    writeDraft(s, project(), null, 39 * day);
    pruneDrafts(s, 40 * day);
    expect(readDraft(s, A)).not.toBeNull();
  });
});
