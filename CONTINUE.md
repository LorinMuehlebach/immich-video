# Continue here

Handoff notes for picking the work up in a new session. Delete or trim this file once the
export works.

## Where things stand (2026-11-29)

The repo was scaffolded in one session and **nothing is committed yet** (`git init` on `main`
only).

What has been checked, and what hasn't:

| | Status |
|---|---|
| `npm test` (66 tests), `npm run check` (svelte-check + tsc), `npm run build` | pass |
| Editor against a real Immich, in a browser | not run yet |
| `deploy/nginx.conf.template` | `nginx -t` passes; editor routes serve `dist` (checked with a local nginx 1.28) |
| Docker image, `deploy/local/compose.yml` (local test stack) | written, not run yet: the devcontainer has no Docker, run it on the host |
| Chaining immich-video → immich-raw → Immich | not tested |
| Export (render an MP4 to Immich, or download) | **not implemented**: the next milestone |

## Decisions already made (don't reopen)

- **Project storage:** the project lives in Immich **asset metadata** on the anchor asset (the
  first file opened), under the key `immich-video.project`, not in an XML sidecar.
  A rendered video will carry `immich-video.render = { anchorAssetId, renderedAt, app }`.
- **Devices:** every device, including **iOS Safari 26+**. Performance comes first. A separate
  iOS encode path is acceptable only as a last resort.
- **Sound:** per-clip volume, mute and fades are in v1.
- **Repo and install:** a separate repo that installs easily next to immich-raw.
  - `packages/kit` (`@immich-plugins/kit`) will later move to a new **immich-plugins** project:
    a plugin host for easy installation of Immich frontend plugins.
  - Keep video-specific code out of it. The contract is in `docs/plugin-contract.md`.
- **Install today:** the immich-video container sits in front (on port 2283) and passes
  requests on to Immich, or to immich-raw's container (`IMMICH_URL=http://immich-raw:80`).
  immich-raw itself was not changed.
- **Same stack as immich-raw:** Svelte 5, Vite 8, Vitest, `@immich/sdk` 3.4.0, `@mdi/js` icons,
  AGPL-3.0.

## Next steps, in order

1. **Make a first commit.** Then add a GitHub remote (planned name:
   `LorinMuehlebach/immich-video`).
2. **Try the editor against the real Immich.** Either the local Docker stack (on the host):
   ```sh
   docker compose -f deploy/local/compose.yml up -d --build
   # http://localhost:8089  admin@example.com / video-editor-local; logs seed has editor links
   ```
   or the dev server against an existing Immich:
   ```sh
   IMMICH_URL=http://<immich>:2283 IMMICH_API_KEY=<key> npm run dev
   # http://localhost:5174/immich-video/?asset=<video id>   and   ?probe
   ```
   Fix whatever breaks. Likely places:
   - `Timeline.svelte`: how scrolling and seeking interact;
   - `player.svelte.ts`: cutting between clips, the moment the next clip should start;
   - `/video/playback` for assets Immich hasn't transcoded.
3. **Phase 1 device tests** (`docs/roadmap.md`):
   - `?probe` on an iPhone over HTTPS (WebCodecs only exists on HTTPS pages);
   - is the WebKit AAC description bug still there?
   - does iOS stall at a cut between two clips?
4. **Phase 2: export**, in `packages/media`:
   1. Mediabunny for reading and writing MP4 (`mediabunny`, at the version that's current
      then).
   2. A worker: `VideoDecoder` → `FrameRenderer` on an `OffscreenCanvas` →
      `new VideoFrame(canvas)` → `VideoEncoder`.
   3. Audio: mix with `gainAt()` at 48 kHz, then `AudioEncoder`. Write the AAC config with
      `aacLcAudioSpecificConfig` instead of trusting Safari's.
   4. Output: upload to Immich, stack it with the anchor, copy date, location and albums, and
      set the render link. Or download.
   5. Hold a Wake Lock while exporting; show progress and a cancel button.
5. **Phase 3:** the UX gaps listed in the roadmap:
   - drag-to-reorder on the timeline;
   - crop handles on the preview;
   - snapping trims to cuts;
   - filmstrip thumbnails along each clip.

## Pitfalls already found

- **Svelte effects that call into `Player` must wrap the call in `untrack()`.** The player reads
  `time`, which changes every frame. Without `untrack` the effect re-runs on every frame: the
  preview would re-attach its videos and playback would seek constantly. See
  `Preview.svelte` and `App.svelte`.
- **Don't call `init()` from `@immich/sdk`.** It sends an empty `x-api-key` header. Set
  `defaults.baseUrl` instead (`lib/api.ts`).
- **`crypto.randomUUID` only exists on HTTPS.** Use `lib/id.ts`, because the editor also runs on
  plain-HTTP LAN addresses.
- **Use WebAudio for volume:** iOS ignores `HTMLMediaElement.volume`, so `GainNode` is the only
  way. The `AudioContext` has to be created on the first Play tap.
- **The preview plays Immich's transcoded copy** (upright H.264). The export will decode the
  originals, and those can carry a rotation flag that has to be applied, plus variable frame
  rates and HEVC.
- **Times are integer microseconds everywhere.** Convert only at the edges: `<video>` uses
  seconds and Immich uses milliseconds.

## Map

- `README.md`: what it is, and how to install it.
- `docs/architecture.md`: the packages, the project model, the preview, and the export design.
- `docs/roadmap.md`: the checklist.
- `docs/plugin-contract.md`: what immich-plugins will rely on.
- `docs/development.md`: the dev server and conventions.
- The sibling repo `/projects/immich-raw`: the reference for the Immich API, saving, stacking,
  the touch helpers and the HTTPS setup (`deploy/https`).
