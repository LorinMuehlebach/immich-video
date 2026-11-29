// Buttons in Immich's own toolbars, styled like Immich's, and a page-change watcher.
import { isInstalledApp } from './routes.ts';

// Immich v3.3.6 / v3.4.0: web/src/lib/components/asset-viewer/AssetViewerNavBar.svelte
export const ACTIONS_SELECTOR = '[data-testid="asset-viewer-navbar-actions"]';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A round icon button styled like `ref` (one of Immich's own); `iconPath` is a 24×24 SVG path. */
export function iconButton(ref: Element | null | undefined, label: string, iconPath: string): HTMLButtonElement {
  const refSvg = ref?.querySelector('svg');
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.title = label;
  if (ref) {
    button.className = ref.className;
  } else {
    // Immich changed its markup; still show a usable round button.
    button.style.cssText =
      'display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:9999px;' +
      'border:0;background:transparent;color:inherit;cursor:pointer;';
  }
  const svg = document.createElementNS(SVG_NS, 'svg');
  for (const [name, fallback] of [
    ['width', '60%'],
    ['height', '60%'],
    ['viewBox', '0 0 24 24'],
    ['class', ''],
    ['stroke', 'transparent'],
    ['stroke-width', '2'],
  ] as const) {
    const value = refSvg?.getAttribute(name) ?? fallback;
    if (value) svg.setAttribute(name, value);
  }
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', iconPath);
  path.setAttribute('fill', 'currentColor');
  svg.append(path);
  button.append(svg);
  return button;
}

/** Opens `url` on click in this tab; Ctrl/Shift/middle click opens a new tab (not in Immich's installed app). */
export function linkTo(button: HTMLButtonElement, url: string): void {
  button.dataset.href = url;
  const open = (newTab: boolean) => (newTab && !isInstalledApp(window) ? window.open(url, '_blank', 'noopener') : location.assign(url));
  button.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    open(e.ctrlKey || e.metaKey || e.shiftKey);
  });
  button.addEventListener('auxclick', (e) => {
    if (e.button !== 1) return;
    e.preventDefault();
    e.stopPropagation();
    open(true);
  });
}

/** Removes the elements carrying `attr`, except those `keep` accepts. */
export function removeMarked(attr: string, keep?: (el: HTMLElement) => boolean): void {
  for (const el of document.querySelectorAll<HTMLElement>(`[${attr}]`)) if (!keep?.(el)) el.remove();
}

/**
 * Calls `onChange` (at most once per frame) whenever Immich navigates or re-renders. Immich is a
 * single-page app, so this watches history calls, the Navigation API and DOM changes.
 */
export function watchPage(onChange: () => void): void {
  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      onChange();
    });
  };
  for (const fn of ['pushState', 'replaceState'] as const) {
    const original = history[fn];
    history[fn] = function (this: History, ...args: Parameters<History['pushState']>) {
      const result = original.apply(this, args);
      schedule();
      return result;
    };
  }
  addEventListener('popstate', schedule);
  (window as { navigation?: EventTarget }).navigation?.addEventListener('navigatesuccess', schedule);
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  schedule();
}
