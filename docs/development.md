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
the HTTPS image of [immich-plugins](https://github.com/LorinMuehlebach/immich-plugins/blob/main/deploy/https/README.md).

Without an API key: log in to the local stack (http://localhost:8089) first; its session cookie
works on the dev server's port too. Restart the dev server after changing a package's `exports`
in `package.json` (Vite caches them).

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

No Playwright here: use `playwright-core` from a checkout of immich-plugins next to this one
(`createRequire` on its `package.json`). Its headless shell and the system libraries it needs:

```sh
(cd ../immich-plugins && node node_modules/playwright-core/cli.js install chromium-headless-shell)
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
- **Shared plugin code lives in immich-plugins** (`@immich-frontend-plugins/kit`, from npm).
  Change it there; the contract is its
  [plugin-contract.md](https://github.com/LorinMuehlebach/immich-plugins/blob/main/docs/plugin-contract.md)
  (manifest v1, `registerPlugin` apiVersion 1).
- **Keep times in microseconds**, and convert only at the edges: `<video>.currentTime` and
  Immich's milliseconds.
- **Touch first:**
  - every control at least 44 px;
  - no hover-only actions;
  - test on a phone before calling a UI change done.

## Pitfalls

- **`isConfigSupported` can say yes and the codec still fail on the first frame.** Test with
  real frames before trusting it (`workingEncoder`, `workingDecoder`).
- **Chromium on some desktop GPUs refuses `new VideoFrame(imageBitmap)`** from a WebGL canvas;
  headless Chromium doesn't. `FrameGrabber` (export.ts) probes four ways with a test frame and
  keeps the first that works.
- **Firefox uploads a `<video>` to WebGL without the file's rotation** (while `videoWidth/Height`
  are upright). `videoRotationIgnored()` probes this once; where it is ignored the player passes
  each video's rotation to the shader.
- **Svelte effects that call into `Player` must wrap the call in `untrack()`** (it reads `time`
  every frame). An effect that writes state its own `$derived` inputs depend on loops: key it on
  a primitive (see the codec probe in `ExportSheet.svelte`).
- **Keep projects out of deep `$state`:** a proxied project breaks `structuredClone`. History and
  the draft use `$state.raw`.
- **Don't call `init()` from `@immich/sdk`:** it sends an empty `x-api-key` header.
- **`crypto.randomUUID` only exists on HTTPS.** Use `lib/id.ts`.
- **Use WebAudio for volume:** iOS ignores `HTMLMediaElement.volume`. The `AudioContext` is
  created on the first Play tap.
- **The preview plays Immich's transcoded copy** (upright H.264); the export decodes the
  originals (rotation handled by Mediabunny).
- **Immich answers 400 for a deleted asset** (3.4 and 4.0); 403/404 and `isTrashed` count as
  missing too, network errors don't.
- **Reading a video's sound means reading the whole file:** Immich's copies interleave sound and
  picture packet by packet, so the waveforms stream each file once (skipped over 300 MB and on
  Data Saver or cellular) and keep the result in IndexedDB.
- **`pkill -f <pattern>` can match its own shell.** Match with a bracket trick
  (`pgrep -f "vit[e]"`).
