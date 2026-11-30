import { describe, expect, it } from 'vitest';
import { neutralColor, parseColor } from './color.ts';
import { lutId, lutName, parseCubeLut, parseLutRef, sha256Hex } from './lut.ts';

const identity2 = `# a comment
TITLE "Identity"
LUT_3D_SIZE 2
DOMAIN_MIN 0 0 0
DOMAIN_MAX 1.0 1 1
0 0 0
1 0 0
0 1 0
1 1 0
0 0 1
1 0 1
0 1 1
1 1 1
`;

describe('parseCubeLut', () => {
  it('reads size and values, red fastest', () => {
    const lut = parseCubeLut(identity2.replace(/\n/g, '\r\n'));
    expect(lut.size).toBe(2);
    expect([...lut.data.slice(0, 6)]).toEqual([0, 0, 0, 1, 0, 0]);
    expect(lut.data.length).toBe(24);
  });

  it('refuses what it cannot use', () => {
    expect(() => parseCubeLut('LUT_1D_SIZE 4\n0 0 0')).toThrow(/1D/);
    expect(() => parseCubeLut(identity2.replace('DOMAIN_MAX 1.0 1 1', 'DOMAIN_MAX 2 2 2'))).toThrow(/DOMAIN_MAX/);
    expect(() => parseCubeLut(identity2.replace('1 1 1\n', ''))).toThrow(/7 of 8/);
    expect(() => parseCubeLut(identity2.replace('\n0 1 1\n', '\n0 x 1\n'))).toThrow(/LUT value/);
    expect(() => parseCubeLut('LUT_3D_SIZE 200')).toThrow(/LUT_3D_SIZE/);
  });
});

describe('sha256Hex', () => {
  const text = (s: string) => new TextEncoder().encode(s);

  it('gives the FIPS 180-2 test values', () => {
    expect(sha256Hex(text(''))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex(text('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex(text('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });

  it('matches WebCrypto across block boundaries', async () => {
    for (const n of [3, 55, 56, 63, 64, 65, 1000]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 31 + 7) & 255);
      const want = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
      expect(sha256Hex(bytes)).toBe(want);
    }
  });
});

describe('lutId', () => {
  it('depends on the table only, not on the formatting', () => {
    const a = lutId(parseCubeLut(identity2));
    const b = lutId(parseCubeLut(identity2.replace('TITLE "Identity"', 'TITLE "Other"').replace(/ 0 /g, ' 0.000 ')));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(b).toBe(a);
    expect(lutId(parseCubeLut(identity2.replace('1 1 1\n', '1 1 0.9\n')))).not.toBe(a);
  });
});

describe('lutName and parseLutRef', () => {
  it('names a LUT after its file', () => {
    expect(lutName('C:\\luts\\Teal Orange.CUBE')).toBe('Teal Orange');
    expect(lutName('/x/.cube')).toBe('LUT');
  });

  it('checks stored references', () => {
    const id = 'a'.repeat(64);
    expect(parseLutRef({ id, name: ' Kodak ' })).toEqual({ id, name: 'Kodak' });
    expect(parseLutRef({ id, name: '' })).toEqual({ id, name: 'LUT' });
    expect(parseLutRef({ id: 'nope', name: 'x' })).toBeNull();
    expect(parseLutRef(null)).toBeNull();
  });

  it('is part of a clip’s colour; a built-in look wins over it', () => {
    const id = 'b'.repeat(64);
    expect(neutralColor().lut).toBeNull();
    expect(parseColor({ lut: { id, name: 'Kodak' }, lookAmount: 60 })).toMatchObject({ look: null, lut: { id, name: 'Kodak' }, lookAmount: 60 });
    expect(parseColor({ look: 'noir', lut: { id, name: 'Kodak' } })).toMatchObject({ look: 'noir', lut: null });
    expect(parseColor({}).lut).toBeNull();
  });
});
