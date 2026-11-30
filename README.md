# immich-video

A simple video editor for [Immich](https://immich.app), running in your browser. Built for phones first.

immich-video adds an **Edit video** button to Immich's viewer. It is a companion to
[immich-raw](https://github.com/LorinMuehlebach/immich-raw) and works the same way: all editing
happens in your browser, and the result goes back into Immich.

It's an unofficial add-on: a small web app you run next to your own Immich. It isn't affiliated
with Immich.

> **Status: early release (0.1).** The editor opens projects, previews, edits and saves them, and
> exports an MP4 into Immich or as a download. Device tests on iOS are still open: see
> [docs/roadmap.md](docs/roadmap.md).

## How it works

- **Projects live in Immich.** A project belongs to the video you opened first, its *anchor*,
  and is saved in that asset's metadata in Immich. Open the anchor again and the project is
  still there.
- **Add more clips.** Add other videos and photos from Immich, taken around the same date.
  Or select several in Immich and press **Make a video**.
- **Simple editing:**
  - split, trim and reorder clips on one timeline;
  - crop (with aspect presets), rotate, flip and straighten;
  - colour like immich-raw (Basic, Tone Curve, Color Mixer, Color Grading, Effects), movie looks
    and your own `.cube` LUTs;
  - speed changes, and transitions between clips (dissolve, dip to black or white);
  - per-clip volume, mute and fades, and soundtracks from the device on their own lanes.
- **Export:** an MP4 saved into Immich (stacked with the video you started from, with its date,
  location and albums) or downloaded.
- **Touch first:**
  - the playhead stays in the middle and you swipe the timeline under it;
  - pinch to zoom the timeline;
  - large trim handles and tap targets;
  - double-tap a slider's label to reset it.
- **Fast on phones:**
  - the preview plays through hardware video decoding with a WebGL pass for the look;
  - export uses the browser's hardware encoders (WebCodecs). That needs HTTPS (or `localhost`).

### Supported browsers

| Browser | Version |
|---|---|
| Chrome / Edge | current versions |
| Android Chrome | current versions |
| Safari | 26+, on iOS and macOS |

Open `/immich-video/?probe` on a device to see what it can export.

## Installation

See [deploy/compose.example.yml](deploy/compose.example.yml). There are two setups:

- **With immich-plugin-loader (recommended):** the
  [immich-plugins](https://github.com/LorinMuehlebach/immich-plugins) loader takes Immich's port
  and serves every plugin under its own path; immich-video is one entry in its `PLUGINS`. This
  is also how immich-video runs next to immich-raw.
- **Alone (until the next releases):** the immich-video container takes Immich's port, serves
  the editor and passes everything else to Immich, adding the button on the way.

The contract between plugins and the loader is
[immich-plugins/docs/plugin-contract.md](https://github.com/LorinMuehlebach/immich-plugins/blob/main/docs/plugin-contract.md).

## Development

```sh
npm install
npm test           # unit tests (vitest)
npm run check      # svelte-check + tsc
IMMICH_URL=http://<your-immich>:2283 IMMICH_API_KEY=<key> npm run dev
# open http://localhost:5174/immich-video/?asset=<video asset id>
```

More in [docs/development.md](docs/development.md). The layout of the code and the reasons
behind it are in [docs/architecture.md](docs/architecture.md).

## Licence

GNU Affero General Public License v3.0, like immich-raw. See [LICENSE](LICENSE).
