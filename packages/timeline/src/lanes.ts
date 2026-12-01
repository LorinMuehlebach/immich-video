// Lanes for things placed freely on the timeline (soundtracks under the clips, overlays above
// them), so overlapping ones don't cover each other.
import type { Micros } from './types.ts';

export interface LaneSpan {
  id: string;
  start: Micros;
  end: Micros;
}

/**
 * A lane for each span (0 = the one next to the clips). A span keeps its lane from `previous`
 * while that lane is free there, so dragging one doesn't make the others jump; `moving` (the one
 * being dragged) gets its lane last.
 */
export function spanLanes(spans: readonly LaneSpan[], previous: ReadonlyMap<string, number> = new Map(), moving: string | null = null): Map<string, number> {
  const lanes: [Micros, Micros][][] = [];
  const out = new Map<string, number>();
  const free = (lane: number, s: LaneSpan) => !(lanes[lane] ?? []).some(([a, b]) => s.start < b && a < s.end);
  const order = [...spans].sort((x, y) => Number(x.id === moving) - Number(y.id === moving));
  // Spans keeping their previous lane first, then the rest from left to right.
  const keeping = order.filter((s) => s.id !== moving && previous.has(s.id));
  const placing = order.filter((s) => !keeping.includes(s));
  const put = (s: LaneSpan, lane: number) => {
    (lanes[lane] ??= []).push([s.start, s.end]);
    out.set(s.id, lane);
  };
  const rest: LaneSpan[] = [];
  for (const s of keeping) {
    const lane = previous.get(s.id)!;
    if (free(lane, s)) put(s, lane);
    else rest.push(s);
  }
  for (const s of [...rest, ...placing]) {
    let lane = previous.get(s.id) ?? 0;
    if (!free(lane, s)) {
      lane = 0;
      while (!free(lane, s)) lane++;
    }
    put(s, lane);
  }
  return out;
}
