// Undo/redo over whole projects. The timeline operations never change a project in place, so a
// history entry is just the previous project (cheap: unchanged clips are shared).
import type { Project } from '@immich-video/timeline';

const LIMIT = 200;
/** Changes with the same key within this time become one undo step (a slider drag). */
const COALESCE_MS = 1000;

export class History {
  current = $state.raw<Project>(null!);
  #past = $state.raw<Project[]>([]);
  #future = $state.raw<Project[]>([]);
  /** The project as last saved to Immich. */
  #saved = $state.raw<Project | null>(null);
  #lastKey: string | null = null;
  #lastAt = 0;

  constructor(project: Project, saved: boolean) {
    this.current = project;
    this.#saved = saved ? project : null;
  }

  get canUndo(): boolean {
    return this.#past.length > 0;
  }
  get canRedo(): boolean {
    return this.#future.length > 0;
  }
  get dirty(): boolean {
    return this.current !== this.#saved;
  }

  /**
   * Makes `next` current. With `key` (e.g. "color:exposure:<clip>"), repeated changes with the same key in
   * quick succession replace each other instead of adding undo steps.
   */
  commit(next: Project, key: string | null = null): void {
    if (next === this.current) return;
    const now = Date.now();
    const merge = key !== null && key === this.#lastKey && now - this.#lastAt < COALESCE_MS && this.#past.length > 0;
    if (!merge) this.#past = [...this.#past, this.current].slice(-LIMIT);
    this.current = next;
    this.#future = [];
    this.#lastKey = key;
    this.#lastAt = now;
  }

  undo(): void {
    const prev = this.#past.at(-1);
    if (!prev) return;
    this.#past = this.#past.slice(0, -1);
    this.#future = [this.current, ...this.#future];
    this.current = prev;
    this.#lastKey = null;
  }

  redo(): void {
    const [next, ...rest] = this.#future;
    if (!next) return;
    this.#future = rest;
    this.#past = [...this.#past, this.current];
    this.current = next;
    this.#lastKey = null;
  }

  markSaved(project: Project = this.current): void {
    this.#saved = project;
  }
}
