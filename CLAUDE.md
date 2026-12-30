# immich-video

Browser-based video editor plugin for Immich, a sibling project to [immich-raw](https://github.com/LorinMuehlebach/immich-raw)
(checked out next to this repo as `../immich-raw`).

- **Starting a session:** read `CONTINUE.md` first. It has the current state and where to look;
  the decisions are in `docs/architecture.md`, the open work in `docs/roadmap.md`.
- **Before calling a change done,** run `npm test`, `npm run check` and `npm run build`.
- **Keep `packages/timeline` pure** (no DOM, no fetch) and tested.
- **Shared plugin code is `@immich-frontend-plugins/kit`** from immich-plugins (`../immich-plugins`, on npm).
  Change it there, not here; the contract is its `docs/plugin-contract.md`.
- **Branches:** new work goes on `testing`; only releases go to `main`.
- **Releases:** a `v*` tag publishes `ghcr.io/<owner>/immich-video` (`.github/workflows/images.yml`);
  a push to main publishes `:latest`. Ask before tagging.
