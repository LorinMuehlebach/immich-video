# Installation

immich-video runs next to your own Immich. There are two ways to set it up:

- **With immich-plugin-loader (recommended):** the
  [immich-plugins](https://github.com/LorinMuehlebach/immich-plugins) loader goes in front of
  Immich, on Immich's port, and serves immich-video (and other plugins, such as immich-raw) under
  their own paths. It adds their buttons to Immich's pages and passes everything else to Immich.
- **Alone (until the next releases):** the immich-video container itself goes in front of Immich,
  passes everything else on, and adds the buttons on the way. Use the loader instead if you run
  immich-raw too.

Your reverse proxy, the mobile apps and other clients keep working as before in both.

## Requirements

- **Immich 3.4.x or 4.0.x,** run with Docker Compose. Upgrading Immich from 3.4 to 4.0 keeps the
  projects: they are in the assets' metadata, which the upgrade carries over unchanged.
- **HTTPS for exporting.** Browsers give a page their video encoders (WebCodecs) only over HTTPS or
  on `localhost`. Over plain HTTP (`http://192.168.x.x:2283`) you can edit and save projects, but
  not export. Put Immich behind a reverse proxy with a certificate, as Immich's own docs describe.
- **A current browser:** Chrome, Edge, Firefox, or Safari 26+ ([browsers](mobile.md#browsers)).

The image is `ghcr.io/lorinmuehlebach/immich-video`, for x86-64 and ARM64. It holds only the
editor's files and an nginx; all the work happens in the browser.

## With immich-plugin-loader (recommended)

1. In the `docker-compose.yml` you run Immich with, add the loader and immich-video:

   ```yaml
     immich-plugin-loader:
       container_name: immich_plugin_loader
       image: ghcr.io/lorinmuehlebach/immich-plugin-loader:latest
       ports:
         - '2283:80'
       environment:
         PLUGINS: immich-video=http://immich-video:80
       depends_on:
         - immich-server
       restart: always

     immich-video:
       container_name: immich_video
       image: ghcr.io/lorinmuehlebach/immich-video:latest
       restart: always
   ```

   More plugins are more entries in `PLUGINS`, separated by commas
   (`immich-raw=http://immich-raw:80,immich-video=http://immich-video:80`).

2. Take the port away from `immich-server` (remove or comment out its `ports:` lines):

   ```yaml
     immich-server:
       # ... unchanged ...
       # ports:
       #   - '2283:2283'
   ```

3. Start it: `docker compose up -d`.

`<your-immich>/immich-plugins/` shows whether each plugin is running. The loader's documentation
covers HTTPS, your own reverse proxy and its userscript.

## Alone

1. Add the immich-video service, on Immich's port:

   ```yaml
     immich-video:
       container_name: immich_video
       image: ghcr.io/lorinmuehlebach/immich-video:latest
       ports:
         - '2283:80'
       environment:
         IMMICH_URL: http://immich-server:2283   # where Immich is (this is the default)
       depends_on:
         - immich-server
       restart: always
   ```

2. Take the port away from `immich-server`, as above.
3. `docker compose up -d`.

Port 2283 now leads to immich-video, which passes everything on to Immich.
- **Reverse proxies reaching Immich by container name** (for example `http://immich-server:2283`,
  or Traefik labels on `immich-server`) need one change: point them at `immich-video`, port 80.
- **A differently named Immich container:** set `IMMICH_URL`.

Both setups are also in [deploy/compose.example.yml](../deploy/compose.example.yml).

## Check that it works

Open a video in Immich: the toolbar has an **Edit video** button. Select a few videos and photos:
the selection bar has **Make a video**.

`<your-immich>/immich-video/?probe` shows what your browser can export
([Device check](mobile.md#device-check)).

## Updating

```sh
docker compose pull immich-video
docker compose up -d
```

`:latest` follows the main branch; a version tag (`:0.3.0`) stays put. Projects are stored in
Immich, so updating or replacing the container loses nothing.

## Building the image yourself

From a checkout of this repository, replace `image:` with:

```yaml
    build:
      context: /path/to/immich-video
      dockerfile: deploy/Dockerfile
```

## Uninstalling

Give the port back to `immich-server`, and remove the immich-video service (and the loader, or its
entry in `PLUGINS`). Then `docker compose up -d --remove-orphans`.

Your exports stay in Immich as ordinary videos. The projects stay in the anchors' metadata, where
they do no harm; installing immich-video again finds them.
