# Development

Requirements: Node 22+ and an Immich 3.4 or 4.0 server to talk to.

```sh
npm install
npm test           # vitest: packages/*/src/**/*.test.ts and apps/*/src/**/*.test.ts
npm run check      # svelte-check (editor) + tsc (packages)
npm run build      # inject.js, then the editor into apps/editor/dist
```

## Local test stack (Docker)

A throwaway Immich 3.4 with the immich-video container, built from this checkout, in front of it.
A one-shot `seed` service creates the login and uploads three generated test clips (album
"immich-video samples"). It doesn't touch an Immich you already run.

```sh
docker compose -f deploy/local/compose.yml up -d --build   # start; rerun after changes
docker compose -f deploy/local/compose.yml logs seed       # editor links for the test clips
docker compose -f deploy/local/compose.yml down -v         # remove it all
```

**The same on Immich 4** (a separate project with its own data, on port 8091), to check both
versions:

```sh
docker compose -f deploy/local/compose.yml -f deploy/local/compose.v4.yml -p immich-video-v4 up -d --build
docker compose -f deploy/local/compose.yml -f deploy/local/compose.v4.yml -p immich-video-v4 down -v
```

Open http://localhost:8089 and log in as `admin@example.com` / `video-editor-local`. Open a clip
and use the "Edit video" button, or the links from the seed log. `LOCAL_PORT` changes the port,
and `LOCAL_BIND=0.0.0.0` lets other devices on the network in.

## Dev server against your Immich

Set two environment variables:
- `IMMICH_URL`: your Immich server. `/api` is proxied there.
- `IMMICH_API_KEY`: an API key. The dev server adds it to every proxied request, because
  `<video>` elements can't send headers. It is used in development only; production uses
  Immich's session cookie.

```sh
IMMICH_URL=http://192.168.1.10:2283 IMMICH_API_KEY=... npm run dev
```

Then open http://localhost:5174/immich-video/?asset=<a video asset id>, or `?probe` for the
device report.

To test on a phone on the same network, start Vite with `--host` and open the computer's address.
WebCodecs needs a secure context, though, so the export tests need HTTPS, for example through
the DuckDNS/Caddy setup from immich-raw.

## Headless Chromium on the GPU (devcontainer)

Headless Chromium only uses the GPU when it is told to, and it turns WebGL off entirely when
it can't start a GPU process. What works in the devcontainer (with `/dev/dri` passed in and
Mesa installed):

- unset `DISPLAY` and `WAYLAND_DISPLAY`, and pass `--ozone-platform=headless`. Otherwise
  Chromium tries to draw to VS Code's forwarded display and its GPU process exits;
- `--use-gl=angle --use-angle=gl-egl` (OpenGL ES on radeonsi), or `--use-angle=vulkan
  --enable-features=Vulkan` (RADV); add `--ignore-gpu-blocklist`;
- without those flags it falls back to SwiftShader. `?probe` then shows "Hardware accelerated ✗".

### Setting up the browser (after a container rebuild)

No Playwright here: use `playwright-core` from `/projects/immich-plugins` (`createRequire` on its
`package.json`). Its headless shell and the system libraries it needs:

```sh
(cd /projects/immich-plugins && node node_modules/playwright-core/cli.js install chromium-headless-shell)
sudo apt-get install -y libatk1.0-0t64 libatk-bridge2.0-0t64 libdbus-1-3 libxcomposite1 \
  libxdamage1 libxfixes3 libxrandr2 libasound2t64 libatspi2.0-0t64
```

Log in with `POST http://localhost:8089/api/auth/login` and add its `accessToken` as the
`immich_access_token` cookie for `localhost` (it works on the dev server's port too).

## Debugging an export (hardware codecs)

- The export logs every codec decision to the browser console under `[immich-video export]`:
  the decoder and encoder configs, what `isConfigSupported` answers for each hardware setting,
  each attempt with its full error, and how frames are taken from the renderer. When a hardware
  decoder fails, it also decodes with a plain `VideoDecoder` and says whether the decoder
  itself fails or only drawing its frames does.
- `?probe&asset=<id>` has a "Test decoding" button: the same steps for one video, as a table.
- The Export sheet's options can turn hardware codecs off ("Use hardware decoding and
  encoding").
- **Firefox on Ubuntu: use the non-Snap build** (Mozilla's APT repository). The Snap brings its
  own VA-API/Mesa libraries; its WebCodecs hardware decoder failed on every video (an AMD 780M,
  Mesa 26), while the non-Snap Firefox on the same machine works.
- Firefox's own media logs say why its hardware decoder (VA-API on Linux) gives up: open
  `about:logging`, choose the "Media playback" preset or add the modules
  `PlatformDecoderModule:5,PlatformEncoderModule:5,FFmpegVideo:5,WebCodecs:5`, start logging,
  run the export, stop logging. `about:support` → Media lists the codecs it decodes in hardware.

## Conventions

- **Keep `packages/timeline` pure:** no DOM, no fetch. Every operation gets a test.
- **Shared plugin code lives in immich-plugins** (`@immich-frontend-plugins/kit`). Until kit 0.1 is on
  npm it is linked from a checkout next to this one (`../immich-plugins`).
- **Keep times in microseconds**, and convert only at the edges: `<video>.currentTime` and
  Immich's milliseconds.
- **Touch first:**
  - every control at least 44 px;
  - no hover-only actions;
  - test on a phone before calling a UI change done.
