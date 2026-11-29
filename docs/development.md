# Development

Requirements: Node 22+ and an Immich 3.4 server to talk to.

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

## Conventions

- **Keep `packages/timeline` pure:** no DOM, no fetch. Every operation gets a test.
- **Keep `packages/kit` free of anything video-specific.** It will move to immich-plugins.
- **Keep times in microseconds**, and convert only at the edges: `<video>.currentTime` and
  Immich's milliseconds.
- **Touch first:**
  - every control at least 44 px;
  - no hover-only actions;
  - test on a phone before calling a UI change done.
