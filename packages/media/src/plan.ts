// Which pictures each frame of the export shows. Output frames come at the project's frame rate;
// a clip's frames show its source at sourceAt() (at its speed), so a fast clip skips source
// frames and a slow one shows some twice. In a transition a frame shows two clips.
import {
  dipColor,
  frameDuration,
  locate,
  projectDuration,
  SECOND,
  transitionAt,
  transitionLayers,
  type Micros,
  type Project,
} from '@immich-video/timeline';

export interface ClipFrames {
  clipIndex: number;
  /** Index of the clip's first frame in the export. */
  firstFrame: number;
  /** For each of the clip's frames in turn: the time in its source to show. */
  sourceTimes: Micros[];
}

/** One clip's picture in an output frame, drawn in order over the ones before. */
export interface FrameLayer {
  clipIndex: number;
  /** < 1: blended over the layer before (a dissolve). */
  alpha: number;
  /** 0..1 of the way to `dipColor` (a dip to black or white). */
  dip: number;
  dipColor: [number, number, number];
}

export interface FramePlan {
  frameCount: number;
  /** Microseconds per output frame (not rounded: 29.97 fps is 33366.67). */
  frameDuration: number;
  /**
   * Each clip's frames, in the order the clips start. A clip's frames are consecutive; in a
   * transition two clips' runs overlap.
   */
  clips: ClipFrames[];
  /** For each output frame: the clips it shows (one, or two in a transition). */
  frames: FrameLayer[][];
}

/** Timeline time of output frame `k`, whole microseconds. */
export const frameTime = (plan: FramePlan, k: number): Micros => Math.round(k * plan.frameDuration);

export function framePlan(project: Project): FramePlan {
  const step = frameDuration(project.canvas.fps);
  const duration = projectDuration(project);
  // Every frame that starts before the end; a last partial frame is kept.
  const frameCount = duration > 0 ? Math.max(1, Math.ceil(duration / step - 1e-6)) : 0;
  const runs = new Map<number, ClipFrames>();
  const frames: FrameLayer[][] = [];
  const add = (k: number, clipIndex: number, sourceTime: Micros) => {
    let run = runs.get(clipIndex);
    if (!run) runs.set(clipIndex, (run = { clipIndex, firstFrame: k, sourceTimes: [] }));
    run.sourceTimes.push(sourceTime);
  };
  for (let k = 0; k < frameCount; k++) {
    const t = Math.min(Math.round(k * step), duration - 1);
    const layers: FrameLayer[] = [];
    const tr = transitionAt(project, t);
    if (tr) {
      const { from, to } = transitionLayers(tr.kind, tr.progress);
      const color = dipColor(tr.kind);
      if (from) {
        add(k, tr.from.index, tr.from.sourceTime);
        layers.push({ clipIndex: tr.from.index, alpha: from.alpha, dip: from.dip, dipColor: color });
      }
      if (to) {
        add(k, tr.to.index, tr.to.sourceTime);
        layers.push({ clipIndex: tr.to.index, alpha: to.alpha, dip: to.dip, dipColor: color });
      }
    } else {
      const at = locate(project, t);
      if (at) {
        add(k, at.index, at.sourceTime);
        layers.push({ clipIndex: at.index, alpha: 1, dip: 0, dipColor: [0, 0, 0] });
      }
    }
    frames.push(layers);
  }
  const clips = [...runs.values()].sort((a, b) => a.firstFrame - b.firstFrame || a.clipIndex - b.clipIndex);
  return { frameCount, frameDuration: step, clips, frames };
}

/** The plan's length in seconds, for progress and file size estimates. */
export const planSeconds = (plan: FramePlan): number => (plan.frameCount * plan.frameDuration) / SECOND;
