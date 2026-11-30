# immich-video

Browser-based video editor plugin for Immich, a sibling project to `/projects/immich-raw`.

- **Starting a session:** read `CONTINUE.md` first. It has the current state, the decisions
  already made and the next steps.
- **Before calling a change done,** run `npm test`, `npm run check` and `npm run build`.
- **Keep `packages/timeline` pure** (no DOM, no fetch) and tested.
- **Shared plugin code is `@immich-frontend-plugins/kit`** from `/projects/immich-plugins` (linked as
  `file:` until kit 0.1 is on npm). Change it there, not here; the contract is its
  `docs/plugin-contract.md`.
