// The export's progress as a system notification, when the editor runs as an installed web app
// (Immich added to the home screen or installed from the browser). There the tab title isn't
// seen, while the notification shade is. Notifications have no progress bar of their own, so the
// body draws one with characters, and each update replaces the previous one (same tag, silently).

const TAG = 'immich-video-export';
const CELLS = 20;
/** Updates at most this often (and only when the whole percent changes). */
const INTERVAL_MS = 1000;

/** A bar of `cells` characters for a fraction 0–1, e.g. "██████░░░░░░░░░░░░░░". */
export function progressBar(fraction: number, cells = CELLS): string {
  const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  const full = Math.floor(f * cells + 1e-9);
  return '█'.repeat(full) + '░'.repeat(cells - full);
}

/** The page runs as an installed web app (its own window, not a browser tab). */
export function isInstalledApp(): boolean {
  const modes = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'];
  if (typeof matchMedia === 'function' && modes.some((m) => matchMedia(`(display-mode: ${m})`).matches)) return true;
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function supported(): boolean {
  return typeof Notification !== 'undefined' && 'serviceWorker' in navigator && window.isSecureContext;
}

let registration: Promise<ServiceWorkerRegistration | null> | null = null;
/** The editor's own service worker (scoped to the editor's path), registered on first use. */
function worker(): Promise<ServiceWorkerRegistration | null> {
  registration ??= navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}notify-sw.js`, { scope: import.meta.env.BASE_URL })
    .then(async (reg) => {
      if (reg.active) return reg;
      // Fresh install: wait for it to activate (showNotification needs an active worker).
      const pending = reg.installing ?? reg.waiting;
      if (pending)
        await new Promise<void>((resolve) => {
          const check = () => pending.state === 'activated' && resolve();
          pending.addEventListener('statechange', check);
          check();
        });
      return reg;
    })
    .catch(() => null);
  return registration;
}

export type ExportNotice = {
  progress(fraction: number, label: string): void;
  done(text: string): void;
  failed(text: string): void;
  /** Cancelled: the notification goes away. */
  clear(): void;
};

const NONE: ExportNotice = { progress() {}, done() {}, failed() {}, clear() {} };

/**
 * Starts the export's notification. Call it from the Export click: the permission is asked for
 * then (browsers allow asking only from a tap or click). Outside an installed app, or without
 * permission, it does nothing.
 */
export function exportNotice(): ExportNotice {
  if (!supported() || !isInstalledApp() || Notification.permission === 'denied') return NONE;
  const permission = Notification.permission === 'granted' ? Promise.resolve('granted') : Notification.requestPermission().catch(() => 'denied');
  const ready = permission.then((p) => (p === 'granted' ? worker() : null));
  let shownPercent = -1;
  let shownAt = 0;
  let finished = false;
  // Kept in order: a late progress update must not replace the final notice.
  let queue: Promise<unknown> = Promise.resolve();
  const show = (title: string, options: NotificationOptions & { renotify?: boolean }) => {
    queue = queue.then(async () => {
      const reg = await ready;
      await reg?.showNotification(title, { tag: TAG, ...options }).catch(() => {});
    });
  };
  return {
    progress(fraction, label) {
      if (finished) return;
      const percent = Math.floor(fraction * 100);
      const now = Date.now();
      if (percent === shownPercent || (shownPercent >= 0 && now - shownAt < INTERVAL_MS)) return;
      shownPercent = percent;
      shownAt = now;
      show(`Exporting · ${percent} %`, { body: `${progressBar(fraction)}\n${label}`, silent: true, renotify: false });
    },
    done(text) {
      finished = true;
      show('✓ Export done', { body: text, renotify: true });
    },
    failed(text) {
      finished = true;
      show('✗ Export failed', { body: text, renotify: true });
    },
    clear() {
      finished = true;
      queue = queue.then(async () => {
        const reg = await ready;
        for (const n of (await reg?.getNotifications({ tag: TAG }).catch(() => [])) ?? []) n.close();
      });
    },
  };
}
