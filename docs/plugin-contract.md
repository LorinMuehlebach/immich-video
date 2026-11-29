# Plugin contract

immich-raw and immich-video are both *frontend plugins* for Immich. Each is a static web app
served on Immich's own address, under its own path. The browser sends Immich's session cookie
along, so the app uses the user's existing login. Each plugin also adds a small script to
Immich's pages, and that script adds the buttons.

This page lists what every plugin provides. The planned **immich-plugins** project will be a
single front container that installs plugins from this contract alone. The shared browser code
lives in [`packages/kit`](../packages/kit) (`@immich-plugins/kit`). It is written to move to
that repository without changes.

## What a plugin serves

A plugin container answers on port 80. Everything it serves is under `/<name>/`:

| Path | What |
|---|---|
| `/<name>/` | The app (single-page; unknown paths below it return `index.html`). |
| `/<name>/plugin.json` | The manifest, below. |
| `/<name>/inject.js` | Optional: the script added to Immich's pages (an IIFE, no imports). |

### The manifest (`plugin.json`)

```json
{
  "manifestVersion": 1,
  "name": "immich-video",
  "title": "Video editor",
  "version": "0.1.0",
  "inject": "inject.js",
  "immich": ["3.4"]
}
```

| Field | Rules |
|---|---|
| `name` | Lower case, digits and `-`. It is also the URL path. |
| `inject` | Relative to `/<name>/`. No absolute or remote URLs, no `..`. |
| `immich` | The Immich versions (major.minor) the plugin was tested with. |

`parseManifest` in `@immich-plugins/kit/manifest` checks all of this.

## Rules for the injected script

- **Install once.** Guard with a window flag, e.g. `window.__immichVideoButton`.
- **Rely on as little of Immich's DOM as possible.**
  - Selectors go in one place (`@immich-plugins/kit/dom` and `/selection`), with the Immich
    versions they were checked against.
  - Find buttons by an attribute of your own (`data-<name>-…`) and replace them on every
    re-render.
- **Share the page with other plugins.**
  - Use `installDownloadCatcher()` from the kit. It wraps `fetch` once per page for all plugins
    (`window.__immichPluginsSelection`).
  - Prefix localStorage keys with the plugin name (`immich-video.handoff.…`).
- **No dependencies on the Immich SDK.** Use plain `fetch` with the session cookie
  (`@immich-plugins/kit/immich`), so Immich's pages stay fast.
- **Open plugin pages in Immich's own window when Immich runs as an installed app**
  (`isInstalledApp`). A new tab there would leave the app, and on iOS that means leaving its
  storage behind.

## Handing a selection to a plugin page

Immich keeps only the thumbnails on screen in the page. The kit's `selectedIds()` therefore
reads the full selection through Immich's download shortcut. `writeHandoff()` then stores the
ids under a one-off key, and the plugin page receives `?<param>=<key>` and calls
`takeHandoff()`.

## Data in Immich

Plugins keep their state in **asset metadata**, under keys prefixed with the plugin name:
`immich-video.project`, `immich-video.render`, and `raw-editor.*` for immich-raw. Metadata
values must be JSON objects.

## How a host installs plugins (planned)

The immich-plugins container takes Immich's port, like the immich-raw and immich-video
containers do today. It is configured with a list:

```yaml
environment:
  PLUGINS: immich-raw=http://immich-raw:80,immich-video=http://immich-video:80
```

The host would:

1. Fetch each plugin's `/<name>/plugin.json`, then proxy `/<name>/` to that plugin.
2. Add one loader `<script>` to Immich's pages, which loads every plugin's `inject.js`.
3. Pass everything else to Immich.

Until the host exists, each plugin's own container does steps 1–3 for itself and can be chained
in front of another one (see [deploy/compose.example.yml](../deploy/compose.example.yml)).
