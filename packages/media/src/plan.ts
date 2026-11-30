// Which picture each frame of the export shows. Output frames come at the project's frame rate;
// a clip's frames show its source at sourceAt() (at its speed), so a fast clip skips source
// frames and a slow one shows some twice.
import { frameDuration, locate, projectDuration, SECOND, type Micros, type Project } from '@immich-video/timeline';

export interface ClipFrames {
  clipIndex: number;
  /** Index of the clip's first frame in the export. */
  firstFrame: number;
  /** For each of the clip's frames in turn: the time in its source to show. */
  sourceTimes: Micros[];
}

export interface FramePlan {
  frameCount: number;
  /** Microseconds per output frame (not rounded: 29.97 fps is 33366.67). */
  frameDuration: number;
  /** Runs of frames from the same clip, in order. */
  clips: ClipFrames[];
}

/** Timeline time of output frame `k`, whole microseconds. */
export const frameTime = (plan: FramePlan, k: number): Micros => Math.round(k * plan.frameDuration);

export function framePlan(project: Project): FramePlan {
  const step = frameDuration(project.canvas.fps);
  const duration = projectDuration(project);
  // Every frame that starts before the end; a last partial frame is kept.
  const frameCount = duration > 0 ? Math.max(1, Math.ceil(duration / step - 1e-6)) : 0;
  const clips: ClipFrames[] = [];
  for (let k = 0; k < frameCount; k++) {
    const t = Math.min(Math.round(k * step), duration - 1);
    const at = locate(project, t);
    if (!at) continue;
    let run = clips[clips.length - 1];
    if (!run || run.clipIndex !== at.index) {
      run = { clipIndex: at.index, firstFrame: k, sourceTimes: [] };
      clips.push(run);
    }
    run.sourceTimes.push(at.sourceTime);
  }
  return { frameCount, frameDuration: step, clips };
}

/** The plan's length in seconds, for progress and file size estimates. */
export const planSeconds = (plan: FramePlan): number => (plan.frameCount * plan.frameDuration) / SECOND;
