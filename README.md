# immich-video

A simple video editor for [Immich](https://immich.app), running in your browser. Built for phones first.

immich-video adds an **Edit video** button to Immich's viewer. It opens the video in an editor
where you cut it together with other videos and photos, colour it, add text, music and
transitions. The result goes back into Immich as an MP4, stacked with the video you started from.
Your originals are never changed, and the project is stored in Immich, so you can open it again
later and carry on where you left off.

It is a companion to [immich-raw](https://github.com/LorinMuehlebach/immich-raw) and works the same
way: all editing and exporting happens in your browser. It's an unofficial add-on: a small web app
you run next to your own Immich. It isn't affiliated with Immich.

![The editor: a title and a caption over the first clip, the Looks of the Colour tab on the right, the timeline with text lanes, clips, their sound and a song](docs/images/editor.jpg)

> **Status: early release (0.3).** The editor opens projects, previews, edits and saves them, and
> exports an MP4 into Immich or as a download. Tested in Chrome, Edge and Firefox on the desktop;
> device tests on iOS and Android are still open: see [docs/roadmap.md](docs/roadmap.md).

## Features

Each feature has a guide.

- **[Edit from Immich and save back](docs/getting-started.md):** the **Edit video** button on a
  video, **Make a video** from videos and photos selected in Immich, the project saved in Immich,
  and opening it again from the video or from its export.
- **[Cutting](docs/editing.md):** a touch timeline with the playhead in the middle; split, trim,
  reorder and delete clips; photos as still clips; speed from 0.25× to 4×; transitions between
  clips (dissolve, dip to black or white); undo and redo; keyboard shortcuts.
- **[Crop and format](docs/editing.md#crop-rotate-and-the-video-format):** rotate, flip and
  straighten each clip, crop it to a shape, and pick the video's format (16:9, 9:16, 1:1, 4:5).
- **[Colour](docs/colour.md):** the controls of immich-raw and Lightroom: Basic (white balance,
  exposure, tone, vibrance), Tone Curve, Color Mixer, Color Grading and Effects (fade, vignette,
  moving grain); nine movie looks, and your own `.cube` LUTs.
- **[Text and photos over the video](docs/text.md):** titles, captions, a logo or stickers; five
  fonts, four styles, colours; move, scale and turn them with your fingers on the picture; fade,
  pop and slide animations.
- **[Sound and music](docs/sound.md):** volume, mute and fades per clip; songs from your device on
  music lanes under the clips, to move, trim, split and fade.
- **[Export](docs/export.md):** an MP4 saved into Immich (stacked with the video you started from,
  with its date, place and albums) or downloaded; H.264, HEVC, AV1 or VP9, up to the project's
  size, with the browser's hardware encoders.
- **[Phones, tablets and laptops](docs/mobile.md):** one layout for each, finger-sized handles,
  pinch to zoom, and a device check at `/immich-video/?probe`.

Your videos stay with you: decoding, colour, rendering and encoding run in your browser. The server
only serves the editor's files.

## Installation

You need:
- Immich 3.4.x or 4.0.x, run with Docker Compose;
- **HTTPS** (or `localhost`) for exporting: browsers give a page their video encoders only there.
  Editing works over plain HTTP too;
- a current Chrome, Edge, Firefox, or Safari 26+ (iOS and macOS).

**Recommended setup:** [immich-plugin-loader](https://github.com/LorinMuehlebach/immich-plugins)
goes in front of Immich, on Immich's port, and serves immich-video (and immich-raw, if you use it)
under its own path.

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

   With immich-raw too: `PLUGINS: immich-raw=http://immich-raw:80,immich-video=http://immich-video:80`.

2. In the same file, take the port away from `immich-server`: remove or comment out its `ports:` lines.
3. Run `docker compose up -d`.

Port 2283 now leads to the loader, which passes everything on to Immich and adds the buttons. The
[installation guide](docs/installation.md) covers the rest: running immich-video alone, reverse
proxies and HTTPS, updating, building the image and uninstalling.

## Development

```sh
npm install
npm test           # unit tests (vitest)
npm run check      # svelte-check + tsc
npm run build
IMMICH_URL=http://<your-immich>:2283 IMMICH_API_KEY=<key> npm run dev
# open http://localhost:5174/immich-video/?asset=<video asset id>
```

[Development](docs/development.md) has the local Docker stack, headless tests and how to debug an
export. The layout of the code and the reasons behind it are in
[docs/architecture.md](docs/architecture.md).

## Licence

GNU Affero General Public License v3.0, like immich-raw. See [LICENSE](LICENSE).

The text fonts (Inter, Bebas Neue, Playfair Display, Caveat, Anton) are under the SIL Open Font
License 1.1 and come from [Fontsource](https://fontsource.org). immich-video is not affiliated with
Immich.

The screenshots show [Big Buck Bunny](https://peach.blender.org) (© 2008 Blender Foundation,
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)).

## How it was made

immich-video was created using Claude AI tools (Claude Code by Anthropic).
