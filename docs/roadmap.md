# Roadmap

## Done (scaffold)

- [x] Project model, split, trim, reorder, crop, rotate, colour and audio settings, all with tests
- [x] Project saved in and loaded from the anchor's asset metadata
- [x] "Edit video" button on videos; "Make a video" from a selection in Immich
- [x] Touch timeline: centre playhead, swipe to scrub, pinch to zoom, tap to select, trim handles
- [x] WebGL preview with the clip's look; two-element playback; WebAudio volume and fades
- [x] Add sheet (videos and photos taken around the anchor's date)
- [x] Undo/redo, keyboard shortcuts on desktop
- [x] `?probe` device report; plugin manifest; Docker/nginx setup

## Phase 1: device tests

Run `/immich-video/?probe` on each device, then try an export there once the test exporter
exists.

Devices:
- iPhone with Safari 26
- an Android phone with Chrome
- a desktop with Chrome
- a Mac with Safari

What to check:
- [ ] Export a 30 s 1080p iPhone HEVC clip with a colour change and AAC audio. Measure speed
      and peak memory.
- [ ] Check whether Safari's AAC `decoderConfig.description` is still wrong (WebKit 302253).
- [ ] Play a cut between two different videos on iOS: does it stall, and does the WebAudio gain
      apply?
- [ ] Check that chaining immich-video → immich-raw → Immich adds both sets of buttons.

## Phase 2: export

- [ ] `packages/media`: demux with Mediabunny, `VideoDecoder`, a worker with `FrameRenderer` on
      an OffscreenCanvas, `VideoEncoder`, mux
- [ ] Audio mix (resample to 48 kHz, `gainAt`), `AudioEncoder`, AAC config fix
- [ ] Constant frame rate output from variable frame rate phone videos
- [ ] Photos as still frames over their length
- [ ] Save to Immich: upload, stack with the anchor, copy date, location and albums, render link
- [ ] Download (streamed to a file where the browser allows it)
- [ ] Wake Lock, progress, cancel, and the "keep this tab open" note

## Phase 3: nicer editing

- [ ] Long-press and drag to reorder in the timeline (buttons only for now)
- [ ] Crop handles on the preview (presets only for now)
- [ ] Snap trims to the playhead and to other cuts, with haptics on Android
- [ ] Filmstrip thumbnails along each clip (one thumbnail repeated for now)
- [ ] Cross-dissolve between clips
- [ ] Find a missing clip (asset deleted) and offer to remove it

## Later

- [ ] Background music track
- [ ] Titles
- [ ] Speed changes
- [ ] LUTs (immich-raw has the code)
- [ ] Ken Burns pans on photos
- [ ] Move `packages/kit` and the front container into **immich-plugins**
