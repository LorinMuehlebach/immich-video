import { describe, expect, it } from 'vitest';
import { editTarget } from './target.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const video = { id: A, type: 'VIDEO' as const, originalFileName: 'clip.mp4', isTrashed: false };

describe('editTarget', () => {
  it('opens a video as its own anchor', () => {
    expect(editTarget(video, null)).toEqual({ anchorId: A });
  });
  it('opens a render’s project', () => {
    expect(editTarget(video, { app: 'immich-video', anchorAssetId: B, renderedAt: '' })).toEqual({ anchorId: B });
  });
  it('shows no button for photos, trashed or unreadable assets', () => {
    expect(editTarget({ ...video, type: 'IMAGE' }, null)).toBeNull();
    expect(editTarget({ ...video, isTrashed: true }, null)).toBeNull();
    expect(editTarget(null, null)).toBeNull();
  });
});
