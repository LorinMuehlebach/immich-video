// Creative LUTs: .cube files the user imports as a "Custom look", as in immich-raw. The table
// stays in the browser (it can be megabytes); a clip's colour names it by the SHA-256 of its
// table, the same id immich-raw uses, so importing the same file again (in another browser too)
// finds it again. Pure: parsing, the id and the name.

export interface CubeLut {
  size: number;
  /** RGB per node, red fastest (the .cube order). */
  data: Float32Array;
}

/** What a clip's colour stores: the table's id and its name when it was picked. */
export interface LutRef {
  id: string;
  name: string;
}

export const LUT_NAME_MAX = 120;
/** Bigger files are refused (a 65-point .cube is about 7 MB of text). */
export const LUT_MAX_BYTES = 32 * 1024 * 1024;

const num = (s: string | undefined, what: string): number => {
  const v = Number(s);
  if (s === undefined || s.trim() === '' || !Number.isFinite(v)) throw new Error(`Bad ${what}: ${s}`);
  return v;
};

/** A .cube 3D LUT (Adobe/Resolve format): LUT_3D_SIZE, optional TITLE and DOMAIN_MIN/MAX 0..1. */
export function parseCubeLut(text: string): CubeLut {
  let size = 0;
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const key = /^([A-Z][A-Z_0-9]*)\b\s*(.*)$/.exec(line);
    if (key) {
      const [, name, rest] = key;
      if (name === 'LUT_3D_SIZE') size = num(rest, 'LUT_3D_SIZE');
      else if (name === 'DOMAIN_MIN' || name === 'DOMAIN_MAX') {
        const want = name === 'DOMAIN_MIN' ? 0 : 1;
        if (!rest!.trim().split(/\s+/).every((v) => num(v, name) === want)) throw new Error(`Unsupported ${name}: ${rest}`);
      } else if (name === 'LUT_1D_SIZE') throw new Error('1D LUTs are not supported');
      continue; // TITLE and others
    }
    const parts = line.split(/\s+/);
    if (parts.length !== 3) throw new Error(`Bad LUT line: ${line}`);
    for (const p of parts) values.push(num(p, 'LUT value'));
  }
  if (!Number.isInteger(size) || size < 2 || size > 128) throw new Error(`Bad LUT_3D_SIZE ${size}`);
  if (values.length !== size ** 3 * 3) throw new Error(`LUT has ${values.length / 3} of ${size ** 3} entries`);
  return { size, data: Float32Array.from(values) };
}

// SHA-256 (FIPS 180-4). crypto.subtle only exists on HTTPS, and the editor also runs on plain
// HTTP in a LAN, so the id is computed here.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** SHA-256 of `bytes`, as lower-case hex. */
export function sha256Hex(bytes: Uint8Array): string {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const blocks = Math.ceil((bytes.length + 9) / 64);
  const msg = new Uint8Array(blocks * 64);
  msg.set(bytes);
  msg[bytes.length] = 0x80;
  const view = new DataView(msg.buffer);
  const bits = bytes.length * 8;
  view.setUint32(msg.length - 8, Math.floor(bits / 2 ** 32));
  view.setUint32(msg.length - 4, bits >>> 0);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let b = 0; b < blocks; b++) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(b * 64 + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = w[i - 16]! + s0 + w[i - 7]! + s1;
    }
    let [a, bb, c, d, e, f, g, hh] = h as unknown as number[];
    for (let i = 0; i < 64; i++) {
      const t1 = (hh! + (rotr(e!, 6) ^ rotr(e!, 11) ^ rotr(e!, 25)) + ((e! & f!) ^ (~e! & g!)) + K[i]! + w[i]!) >>> 0;
      const t2 = ((rotr(a!, 2) ^ rotr(a!, 13) ^ rotr(a!, 22)) + ((a! & bb!) ^ (a! & c!) ^ (bb! & c!))) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d! + t1) >>> 0;
      d = c;
      c = bb;
      bb = a;
      a = (t1 + t2) >>> 0;
    }
    h[0]! += a!;
    h[1]! += bb!;
    h[2]! += c!;
    h[3]! += d!;
    h[4]! += e!;
    h[5]! += f!;
    h[6]! += g!;
    h[7]! += hh!;
  }
  return [...h].map((v) => v.toString(16).padStart(8, '0')).join('');
}

/**
 * The id a clip names a LUT by: SHA-256 (hex) of its size (uint32) and values (float32), both
 * little-endian, as in immich-raw. Formatting, comments and the TITLE line don't change it.
 */
export function lutId(cube: CubeLut): string {
  const bytes = new Uint8Array(4 + cube.data.length * 4);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, cube.size, true);
  for (let i = 0; i < cube.data.length; i++) view.setFloat32(4 + i * 4, cube.data[i]!, true);
  return sha256Hex(bytes);
}

/** "Teal Orange" from "C:\\luts\\Teal Orange.cube". */
export function lutName(fileName: string): string {
  const base = fileName.replace(/^.*[\\/]/, '').replace(/\.cube$/i, '').trim();
  return (base || 'LUT').slice(0, LUT_NAME_MAX);
}

/** A stored LUT reference, checked; null when unusable. */
export function parseLutRef(v: unknown): LutRef | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !/^[0-9a-f]{64}$/.test(o.id)) return null;
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, LUT_NAME_MAX) : 'LUT';
  return { id: o.id, name };
}
