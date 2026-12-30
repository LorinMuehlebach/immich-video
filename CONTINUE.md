# Continue here

Handoff notes for the next session: the state, what is open, and where to look. Keep it short:
what is built belongs in the user guides (`docs/`) and `docs/architecture.md`, what is open in
`docs/roadmap.md`.

## State

- Released: 0.3.0 (`main`, image `ghcr.io/lorinmuehlebach/immich-video`). `testing` carries the
  waveforms of the clips' own sound on top.
- Works in Chrome, Edge and Firefox (non-Snap) on the desktop, against Immich 3.4 and 4.0
  (`immich: ['3.4', '4.0']` in the manifest; `@immich/sdk` stays 3.4.0, the endpoints used are
  unchanged). Installed behind immich-plugin-loader or standalone.
- Checked headless (Chromium on the GPU, mouse and CDP touch), **not yet by hand or on a real
  phone:** transitions, music lanes, overlays (handles, typing on the picture, lanes), drag to
  reorder, trim snapping, crop handles, the Looks tab with custom `.cube` LUTs and the look
  thumbnails' still fallback, export in a background desktop tab, the export notification in an
  installed app. Safari / iOS and Android are not tried at all.

## Next

In the order of `docs/roadmap.md`: the device tests first (they need HTTPS), then Ken Burns on
photos, then the open export points.

## Where to look

- `README.md`: features (linking the user guides), quick install.
- User guides: `docs/getting-started.md`, `editing.md`, `colour.md`, `text.md`, `sound.md`,
  `export.md`, `mobile.md`, `installation.md`. Update them with UI changes; screenshots in
  `docs/images/`.
- `docs/architecture.md`: packages, project model, preview, export, decisions (don't reopen them
  without asking).
- `docs/development.md`: dev server, local Docker stack (Immich 3.4 and 4.0), headless GPU,
  debugging exports, pitfalls.
- immich-raw (sibling repo): the reference for the Immich API, saving, stacking, colour maths
  (`packages/pipeline/src/color/look.ts`, `shaders.ts`) and LUTs.
- Docker from the devcontainer goes to the host's daemon; every `docker` call asks for approval.
