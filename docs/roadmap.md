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
- [x] ~~Check that chaining immich-video → immich-raw → Immich adds both sets of buttons.~~
  Replaced by immich-plugin-loader: both plugins behind one loader, no chaining.

## Phase 2: export

- [x] `packages/media`: Mediabunny demux, decode, `FrameRenderer` on an OffscreenCanvas,
      encode, mux
- [x] The same in a worker (on the page where a worker can't: no WebGL, WebCodecs or fonts there)
- [x] Audio mix (resample to 48 kHz, `gainAt`, speed with the pitch kept, soundtrack)
- [ ] AAC config fix checked on Safari
- [x] Constant frame rate output (each output frame picks its source frame by time)
- [x] Check with variable frame rate phone videos (by hand)
- [x] Photos as still frames over their length
- [x] Save to Immich: upload, stack with the anchor, copy date, location and albums, render link
- [x] Download (whole file in memory)
- [x] Stream long exports to the browser's file storage (OPFS) instead of memory (memory where
      OPFS is missing)
- [x] Wake Lock, progress, cancel, and the "keep this tab open" note

## Phase 3: nicer editing

- [x] Long-press and drag to reorder in the timeline (also the buttons in the Clip tab)
- [x] Crop handles on the preview ("Crop on the picture" in the Crop tab; presets too)
- [x] Snap trims to the playhead (and the end to songs' and texts' ends), with haptics on Android
- [x] Filmstrip thumbnails along each clip
- [x] Transitions between clips: dissolve, dip to black or white (button on each cut)
- [x] Find a missing clip (asset deleted or in the trash) and offer to remove it

## Later

- [x] Background music track (a file from the device)
- [x] Several soundtracks on music lanes: move, trim, split, fade knobs; clip sound lane with fade knobs
- [x] Waveforms of the clips' own sound (read once per video, kept in the browser)
- [x] Titles: text and photo overlays (Text tab, handles on the picture, lanes on the timeline,
      9:16 safe-zone guide)
- [x] Speed changes
- [x] Colour like immich-raw: Basic, Tone Curve, Color Mixer, Color Grading, Effects, movie looks
- [x] Import .cube LUTs as custom looks (kept in the browser, named by the table's SHA-256)
- [x] Look thumbnails: each look drawn on the clip's current frame
- [ ] Texture / clarity / dehaze (need blurred passes)
- [ ] Ken Burns pans on photos
- [ ] Custom crop: a shape of your own (e.g. 3:2, 21:9, typed in) for a clip's crop and the video
      format, besides Original, 16:9, 9:16, 1:1 and 4:5
- [x] Move `packages/kit` and the front container into **immich-plugins**
