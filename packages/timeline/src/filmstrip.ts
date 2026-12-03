// Where the filmstrip's pictures go along a clip on the timeline, and which moment of its source
// each shows. Pure: the editor decodes the frames.
import { clipSpans, sourceAt } from './ops.ts';
import type { Micros, Project } from './types.ts';

export interface FilmTile {
  /** Timeline time the tile starts at, and how long it is (the last one may be cut short). */
  start: Micros;
  length: Micros;
  /** The source time it shows: the frame at the tile's start. */
  source: Micros;
}

/** At most this many tiles per clip (a long clip zoomed in far is only shown in part anyway). */
export const MAX_TILES = 200;

/**
 * The tiles of clip `index`, each `tileLength` of timeline long, from where the clip is drawn
 * (after the transition before it) to its end, only those overlapping timeline [from, to).
 */
export function filmTiles(project: Project, index: number, tileLength: Micros, from: Micros, to: Micros): FilmTile[] {
  const clip = project.clips[index];
  const span = clipSpans(project)[index];
  if (!clip || !span || tileLength <= 0) return [];
  const out: FilmTile[] = [];
  const first = Math.max(0, Math.floor((from - span.from) / tileLength));
  for (let k = first; out.length < MAX_TILES; k++) {
    const start = span.from + k * tileLength;
    if (start >= span.to || start >= to) break;
    const length = Math.min(tileLength, span.to - start);
    const source = Math.min(Math.max(sourceAt(clip, start - span.start), clip.in), Math.max(clip.in, clip.out - 1));
    out.push({ start, length, source });
  }
  return out;
}
