# Architecture

## Packages

```
apps/editor        Svelte 5 app served at /immich-video/ (touch-first UI)
packages/timeline  The project model and its operations. Pure TypeScript, heavily tested.
packages/render    WebGL2 frame renderer (crop, rotation, flip, straighten, colour, LUTs,
                   overlays). The same shaders for the preview and the export.
packages/media     Capability probing and the export: decode, render, mix, encode, mux, in a
                   worker where the browser can.
packages/inject    The script added to Immich's pages ("Edit video", "Make a video"): one
                   registerPlugin call. @immich-frontend-plugins/kit (from the immich-plugins repo)
                   places the buttons.
deploy/            Dockerfile and nginx template.
```

## The project

- **One magnetic track.** Clips sit end to end with no gaps. Moving or deleting a clip closes
  the gap.
- **Transitions overlap clips.** `clip.transition` (dissolve, dip to black, dip to white, with a
  length) goes into the next clip. The two clips overlap by its length, at most half of either
  clip, so the project gets shorter; the cut counts as the middle of the overlap (`clipSpans`,
  `locate`). `transitionAt` gives both clips at a time, `transitionLayers` how each is drawn and
  `transitionGain` how their sound crossfades (a dip fades the sound out and in with the picture).
- **Soundtracks sit on their own lanes.** `project.soundtracks` are songs from the device (only
  name, size and length are stored; the files stay in the browser, `lib/music.svelte.ts`). Each
  has its own `start` on the timeline and its part of the file (`in`/`out`), so it doesn't move
  with the clips; it can be trimmed, split and faded, and may overlap others (the timeline puts
  overlapping ones on separate lanes, `soundtrackLanes`). Its fade-out ends where it stops, at its
  end or the project's (`soundtrackEnd`, `soundtrackGainAt`). Each clip's own sound shows on a
  lane under the clips and moves with them. Projects with the older single `soundtrack` are read
  as one soundtrack from 0 to the project's end.
- **Integer microseconds.** All times use them, which avoids float drift. Splits and trims snap
  to the project's frame rate (`frames.ts`).
- **Clips point to Immich asset ids, never to files.** A clip has an in point, an out point, a
  transform, colour and audio settings. Photos are clips with a length of their own.
- **Immutable operations.** Each operation in `ops.ts` returns a new project, so undo is a list
  of projects (`apps/editor/src/lib/history.svelte.ts`). A slider drag counts as one undo step
  (changes with the same key are merged).
- **Texts and photos over the video** (`overlays.ts`): `project.overlays`, each with its own
  `start`/`end` on the timeline like a song (it doesn't move with the clips), a centre `x`/`y`
  (0..1 of the canvas), a `size` (fraction of the short edge), `rotate`, `opacity`, and an in and
  an out animation. Array order is drawing order. `overlayStateAt` gives the animated state for
  the preview and the export alike. An overlay that reaches the project's end keeps reaching it
  when the video gets longer or shorter (`followProjectEnd`). Photos use the Immich original
  (thumbnails lose PNG transparency).
- **Stored in Immich** (`stored.ts`).
  - The project is saved as JSON in the anchor asset's metadata (`immich-video.project`), not
    in a sidecar file. The anchor is the first file opened.
  - `parseProject` checks and clamps everything it reads, so a hand edit can't break the
    editor. A stored value this version can't read is `unreadable` ('newer' or 'damaged'),
    never treated as no project, and is never saved over.
  - Each save writes a new `revision`. Save rereads Immich first and asks before replacing a
    project saved elsewhere since (another device or tab).
  - A new field that older editors would silently drop on save needs a `PROJECT_VERSION` bump,
    so older editors see the project as 'newer' and leave it alone.
  - An export carries `immich-video.render = { anchorAssetId, renderedAt, app }`, so its Edit
    button opens the project; the anchor carries `immich-video.last-render = { assetId,
    renderedAt }`.
  - Unsaved changes are kept in `localStorage` as a draft (`apps/editor/src/lib/draft.ts`) until
    they are saved or discarded.

## Preview

- **Playback:** two `<video>` elements play Immich's transcoded copy of each video
  (`/api/assets/<id>/video/playback`). It is H.264 with rotation already applied, so it plays on
  every device. Clips alternate between the two elements (and between two `<img>` for photos):
  while one clip shows, the next loads in the other element, so cuts don't stall, and in a
  transition both play at once.
- **Drawing:** each frame goes through `FrameRenderer` (WebGL2) with the clip's look. In a
  transition it draws two layers: the incoming clip blended over the outgoing one, or faded
  through a colour. Each layer keeps its texture slot, so a seeking clip redraws its last frame.
- **Overlays:** an `OverlayRasterizer` draws each overlay once into a bitmap (2D canvas
  `fillText`, cached by content) and `FrameRenderer.drawOverlays` composites it after the clip
  layers, not colour-graded. The fonts are self-hosted and loaded only once the project has text.
  The handles are a DOM layer over the canvas (`OverlayHandles.svelte`).
- **Sound:** audio runs through WebAudio, one `GainNode` per element. It has to: iOS ignores
  `HTMLMediaElement.volume`. The gain comes from `clipGainAt()` / `soundtrackGainAt()`, the
  same functions the export uses. Each soundtrack plays in an audio element of its own, kept
  within 0.2 s of the playhead.

## Colour

After immich-raw: `timeline/src/color.ts` holds the settings (Lightroom's controls and ranges)
and `looks.ts` the movie looks, which are made from the same controls and add under the clip's
own settings (`effectiveColor`). `render/src/color.ts` turns them into shader uniforms: OKLab
bands and wheels as in immich-raw's `look.ts`, white balance as a matrix, and contrast …
blacks, the parametric curve and fade as one 256-entry tone curve texture. The shader
(`render/src/shaders.ts`) applies them in one pass, the same for preview and export.

Custom looks are `.cube` LUTs the user imports (`timeline/src/lut.ts` parses them). The table
stays in the browser (IndexedDB, `apps/editor/src/lib/luts.svelte.ts`); the clip's colour
stores only `lut: { id, name }`, where `id` is the SHA-256 of the table, as in immich-raw. A clip uses
either a movie look or a custom look, at the same Amount. The renderer gets the tables through
`FrameRenderer.luts` (the export through `ExportOptions.luts`) and applies the LUT as a 3D
texture in display sRGB, before the tone curve. A clip whose table isn't in this browser
renders without it; the Looks tab and the export say so.

## Export

In `@immich-video/media/export` (its own entry, so the encoder library loads only when the
Export sheet opens). The pure parts are tested: `plan.ts` (which clips and source times each output
frame shows; two in a transition, each from its own decoder while it lasts) and `mix.ts` (resampling, the WSOLA speed change that keeps the pitch, the mix of clips
and soundtracks, each music file decoded once). The editor's `lib/render.ts` saves the result to Immich: same date, place and
albums as the anchor, stacked in front of it, `immich-video.render` on the export and
`immich-video.last-render` on the anchor; the previous export moves to the trash.

The design:

1. **Decode:** `VideoDecoder` reads the original from Immich, or Immich's playback copy when it
   has enough pixels for the output (the "fast" source, `copyIsEnough`) or the device can't
   decode the original (for example HEVC on some Android devices).
2. **Render:** the same `FrameRenderer`, on an `OffscreenCanvas` in a worker
   (`export-worker.ts`, driven by `runExport`). The page prepares photos, overlay photos and the
   decoded music (OfflineAudioContext isn't in workers). Where the worker lacks OffscreenCanvas
   WebGL 2, WebCodecs or fonts, the page exports itself. Frames leave WebGL by whichever way
   `FrameGrabber` found to work on this GPU.
3. **Encode:** `VideoEncoder`, preferring hardware: H.264 by default, HEVC if chosen.
4. **Audio:** decode, mix with `gainAt`, then `AudioEncoder` (AAC, or Opus where AAC is
   missing). The AAC config is written by `aacLcAudioSpecificConfig` because of Safari's bad
   description (WebKit bug 302253).
5. **Mux:** Mediabunny writes the MP4 as a stream.
6. **Output:** upload to Immich (stacked with the anchor, with its date, location and albums),
   or download.

Things the export has to get right on phones:
- Keep only a few frames in flight; close every `VideoFrame` right away.
- Stream the file to OPFS (memory where it is missing).
- Hold a screen Wake Lock while exporting.
- Tell the user that leaving the tab pauses the export on phones and tablets.

## Decisions

- **Every device, including iOS Safari 26+.** Performance comes first. A separate iOS encode
  path only as a last resort.
- **Everything runs in the browser.** The container only serves files; videos never go to a
  server of ours.
- **Colour follows immich-raw:** Lightroom's controls and ranges, OKLab bands and wheels. The
  movie looks are built from those controls, not from third-party LUTs.
- **Songs come from the device** and stay in the browser (Immich rejects audio uploads). The mix
  is the songs' volume plus each clip's volume.
- **Installed behind immich-plugin-loader** next to immich-raw; the shared plugin code is
  `@immich-frontend-plugins/kit` from the immich-plugins repo.
- **Same stack as immich-raw:** Svelte 5, Vite, Vitest, `@immich/sdk`, Mediabunny (pinned
  exact), AGPL-3.0.
