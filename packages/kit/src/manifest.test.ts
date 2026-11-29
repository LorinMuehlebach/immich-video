import { describe, expect, it } from 'vitest';
import { injectUrl, parseManifest } from './manifest.ts';

const valid = { manifestVersion: 1, name: 'immich-video', title: 'Video editor', version: '0.1.0', inject: 'inject.js', immich: ['3.4'] };

describe('parseManifest', () => {
  it('accepts a valid manifest', () => {
    const m = parseManifest(valid);
    expect(m).toEqual(valid);
    expect(injectUrl(m!)).toBe('/immich-video/inject.js');
  });
  it('allows a plugin without buttons', () => {
    const { inject: _, ...rest } = valid;
    const m = parseManifest(rest);
    expect(m).not.toBeNull();
    expect(injectUrl(m!)).toBeNull();
  });
  it.each([
    ['wrong version', { ...valid, manifestVersion: 2 }],
    ['bad name', { ...valid, name: '../x' }],
    ['upper-case name', { ...valid, name: 'Video' }],
    ['absolute inject', { ...valid, inject: '/evil.js' }],
    ['remote inject', { ...valid, inject: 'https://evil.example/x.js' }],
    ['parent inject', { ...valid, inject: 'a/../../x.js' }],
    ['bad immich range', { ...valid, immich: ['3'] }],
  ])('rejects %s', (_, value) => {
    expect(parseManifest(value)).toBeNull();
  });
});
