# Continue here

Handoff notes for picking the work up in a new session. Trim this file once the open points
below are done.

## Where things stand (2026-12-03)

Committed on `main` and pushed to the private GitHub repo `LorinMuehlebach/immich-video` (`origin`, over HTTPS:
push with `git -c credential.helper='!gh auth git-credential' push`, or run `gh auth setup-git` once).

| | Status |
|---|---|
| `npm test` (185 tests), `npm run check` (svelte-check + tsc), `npm run build` | pass |
| Editor against a real Immich | works against the local Docker stack (by hand in Chromium/Firefox, and headless Chromium on the GPU) |
| Export (MP4 to Immich or download) | works in Chromium and Firefox (non-Snap); checked with ffprobe: frames, speeds, photos, fades, soundtrack, 2-minute 4K → 1080p |
| Colour (immich-raw-style panels, movie looks) | works, tried by hand in the editor |
| Transitions, export in a background desktop tab, variable-frame-rate phone videos | work, tried by hand |
| Custom looks (`.cube` LUTs) | shader checked headless (inverting LUT, amount, missing table); **the Looks tab not tried by hand yet** |
| `deploy/nginx.conf.template` | `nginx -t` passes |
| Docker image, `deploy/local/compose.yml` | runs (Docker from the devcontainer goes to the host's root daemon; every `docker` call asks for approval) |
| Immich 4.0.1 | works (local stack and an upgraded copy of the 3.4 one), headless Chromium |
| Safari / iOS, Android | not tried |
| Chaining immich-video → immich-raw → Immich | not tested |

### Latest changes

- **Waveforms of the clips' own sound** (2026-12-30): `waveAmplitudes`/`wavePath` in
  timeline/src/wave.ts (tested; songs use them too) on a square-root scale (quiet phone sound
  showed as a hairline). `lib/clip-peaks.svelte.ts` reads each video's peaks once
  (`peaks-reader.ts`, lazy chunk: Mediabunny `AudioSampleSink` over the playback copy, 50/s) and
  keeps them in IndexedDB `immich-video-peaks` (0..255 per peak; `null` = no sound, tagged "no
  sound"). **Cost:** reading only the audio isn't possible cheaply: Immich's copies (ffmpeg) and the
  test files interleave sound packet by packet, so even an exact-range block source read 64 of 97 MB
  (UrlSource: the whole file); it streams the file once instead (8 MiB requests), one video at a
  time, held while playing, skipped over 300 MB and on `navigator.connection` saveData / cellular /
  ≤3g. Checked headless: 6 clips' waves in ~4 s, the next visit from IndexedDB with no reads;
  saveData reads nothing. Possible next step: collect peaks from the preview's own playback
  (no extra data). The filmstrip doesn't honour saveData yet.
- **Phone layout:** the stage's height follows the canvas shape (`--aspect` on `.stage`:
  `min(50dvh, 100vw / aspect + 64px)`), so landscape videos lose the black bars and the tools
  gain ~140 px; under 480 px the time shows its length on a second line (it wrapped into three);
  chip rows (speed, crop shapes, fonts, animations) wrap instead of scrolling sideways, which hid
  the active chip.
- **Immich 4.0 checked** (2026-12-30, v4.0.1, `deploy/local/compose.v4.yml`: a second local stack
  on :8091 with Postgres 19 / VectorChord 1.5): seed, login, the injected Edit video and Make a
  video buttons (4.0's new CSP allows same-origin `inject.js`; the kit's buttons style through
  `style.cssText`, not `<style>` tags), the editor through the production nginx front, filmstrip,
  Add sheet, photo and text overlays, save with a revision, reload, export saved into Immich
  (upload, date, stack, album, `last-render`), the previous export trashed, a trashed clip
  shown as missing (4.0 still answers 400 for a gone asset). **Upgrade:** 4.0.1 on a copy of the
  3.4 stack's volumes (Postgres 14 kept): migrations pass, stored projects byte-identical and
  open the same; Edit video on an export opens its project. `@immich/sdk` stays 3.4.0 (the
  endpoints used are unchanged). Manifest `immich: ['3.4', '4.0']`. Not checked: the plugin loader
  (immich-plugins) on 4.0, and 4.0 behind an HTTPS proxy.
  Harmless: the inject's lookup of `immich-video.render` on a plain video answers 400 (not
  found) on both versions, which shows in the console.
- **Stored projects are protected** (`readStored`, `saveConflict`, `toStored(project, revision)`
  in timeline/src/stored.ts, tested): a stored value this version can't read is `unreadable`
  ('newer' version, or 'damaged'), never `none`; `open()` stops with a message (damaged: a
  "Start over" link, `?replace=damaged`). Each save writes a new `revision`; Save rereads Immich
  first and asks before replacing a project saved elsewhere since (two devices or tabs; an older
  editor, which drops `revision`, counts as a change), and never saves over an unreadable one.
- **Local draft** (`lib/draft.ts`, tested): the on-screen project in `localStorage`
  (`immich-video.draft.<anchor>`, 400 ms after each change, also on `pagehide` and when the page is
  hidden) while there are unsaved changes; cleared on save; a blue bar offers Restore / Discard on
  open; drafts older than 30 days are dropped. The undo history stays in the session.
  Checked headless: reload → Restore (undoable) / Discard, two tabs (dismiss and accept), newer and
  damaged projects (mocked), restoring a clip with a look.

- **Export progress as a notification in an installed web app** (`display-mode` standalone,
  fullscreen, minimal-ui or window-controls-overlay, or iOS `navigator.standalone`):
  `lib/export-notice.ts` asks for permission on the Export click and shows a text bar
  ("████░░…", percent, stage) through the editor's own service worker
  (`apps/editor/public/notify-sw.js`, scope `/immich-video/`, no fetch handler; a tap focuses the
  editor). One tag, so each update replaces the last silently (at most once a second); at the end
  "Export done" or "Export failed", cleared on cancel. Web notifications have no real progress
  bar. Checked headless: the worker registers with that scope. The headless shell grants no
  notification permission and can't emulate `display-mode`, so the notification itself is
  **not seen yet**: try it in Immich installed on a phone and on a desktop.

- **Portrait phone videos in Firefox:** Firefox uploads a `<video>` to WebGL as stored, without
  the file's rotation (while `videoWidth/Height` are upright), so iPhone portrait videos came out
  sideways and squeezed in the preview whenever Immich served the original (rotation tag kept).
  `videoRotationIgnored()` (`render/src/video-rotation.ts`) probes this once with an embedded
  rotated 32×16 VP9 clip; where it is ignored, the player reads each video's rotation with
  Mediabunny (`@immich-video/media/rotation`) and passes it as `FrameRenderer.draw`'s `turn`,
  added to the clip's quarter turns in the shader. Checked headless: Firefox (probe true, turn
  90, upright) and Chromium (probe false); **not yet seen with a real iPhone file in the editor**.
  Export and the 2D-canvas paths (look thumbnails) were already right.

- **Look thumbnails** in the Looks tab: each look (built-in and custom) drawn on the selected
  clip's frame at the playhead, with the clip's crop and other colour settings (the chosen look
  at its amount, the others at 100 %). When the playhead isn't on the clip, Immich's preview
  still is used. A second small `FrameRenderer` (`lib/look-thumbs.ts`) draws them while the
  section is open and is freed when it closes (`FrameRenderer.dispose`); redrawn 120 ms after
  an edit or a new paused frame, not while playing. Checked headless (desktop and phone width,
  no errors); **the still fallback (playhead on another clip) not seen yet**.

- **Sound lanes in the timeline:** under the clips, each clip's own sound (volume, fades,
  transitions drawn as a level; tap it for the Audio tab), then music lanes. `project.soundtracks`
  replaces the single `soundtrack` (old projects are converted on read). Songs are added at the
  playhead ("Add music" on the empty lane, or the Music tab), and can be moved (snapping to cuts, the playhead and
  other songs), trimmed by their ends, split with the scissors (when a song is selected), and
  deleted. Fade knobs in the top corners of the selected song or clip sound: drag in to add a
  fade, back to the corner or double-tap to remove it. Waveforms of the songs (peaks read once
  at 8 kHz). Files are kept in IndexedDB by name and size (`soundtrackFileKey`), so a song is found
  in every project in this browser. Checked headless (add, move, trim, fades, play: no errors);
  **not tried by hand or on touch yet**, nor iOS (songs that start later rely on each audio
  element being "unlocked" by the Play tap).

- **Custom looks (`.cube` LUTs)** in the Looks tab: "Import .cube" (several files at once),
  pick one like a movie look (one Amount for both), × removes it from this browser.
  `timeline/src/lut.ts` (parser, SHA-256 id as in immich-raw, `parseLutRef`), `ColorAdjust.lut`,
  `apps/editor/src/lib/luts.svelte.ts` (IndexedDB `immich-video-luts`, memory fallback),
  `FrameRenderer.luts` (3D RGBA16F texture, before the tone curve), `ExportOptions.luts`. A
  clip whose LUT isn't in this browser renders without it: the Looks tab shows it as "not in this
  browser", the export warns.

- **Export in the background:** progress shows in the tab title ("42 % · Exporting"); on phones
  and tablets a warning to keep the page in front (they pause background pages), and a note
  when it was hidden meanwhile; the screen wake lock is asked for again on return. Desktop
  browsers keep exporting in a background tab (it runs in a worker; no timers or rAF in the
  loop), but that is **not tested by hand yet**: Playwright keeps every page
  "visible", so it can't be tested headless.

- **Transitions** (button on each cut in the timeline): dissolve, dip to black, dip to white,
  0.1–3 s, "Apply to all cuts". Clips overlap (`clip.transition`, `overlapAfter`, `clipSpans`,
  `transitionAt` in `timeline/src/ops.ts`). Preview: clips alternate between the two
  `<video>`/`<img>` elements and the renderer draws two layers (`Layer`: slot, alpha, dip).
  Export: `plan.ts` gives each frame's layers; each clip has its own `CanvasSink` while it shows.
  Checked headless (preview in Chromium, export frames with ffmpeg); not by hand yet.

- **Sliders like immich-raw** (`ui/Slider.svelte`): one row (label, track, value); double-click
  or double-tap the label or track to reset, click the value to type one, Shift+arrows ×10.
- **Straighten zooms in** (`straightenZoom` in `render/src/geometry.ts`): the smallest zoom that
  keeps the rotated crop inside the picture, so no black corners, in the preview and exports.

### What was built in the session before

- **Timeline:** the strip follows the playhead while playing (a mouse click used to stop that);
  mouse drag scrubs; ⏮/⏭ step one frame (also ← → and , .).
- **Clip speed** 0.25×–4× (`clip.speed`, `sourceAt`/`offsetOf` in `ops.ts`); the preview keeps
  the pitch (`preservesPitch`), the export too (WSOLA in `media/src/mix.ts`).
- **Preview never goes black** while editing or scrubbing: the renderer redraws its last frame
  (`FrameRenderer.redraw`), seeks are skipped when the frame stays and merged while scrubbing.
- **Soundtrack** from a file on the device (Immich rejects audio uploads): `project.soundtrack`,
  file kept in IndexedDB per anchor (`lib/music.svelte.ts`), Music tab with volume, original
  sound, start in song, fades.
- **Laptop layout:** tools in a right column at ≥ 900 px landscape.
- **Export (Phase 2):** `packages/media` (`export.ts`, `mix.ts`, `plan.ts`, `settings.ts`),
  `lib/render.ts` (save to Immich: same date/place/albums, stacked in front of the anchor,
  previous export to trash), `ui/ExportSheet.svelte` (loaded on demand: Mediabunny is big).
  - Options: H.264/HEVC/AV1/VP9 (what the browser encodes at that size), quality, resolution,
    frame rate, AAC/Opus/none, hardware on/off; size estimate; remembered per device.
  - The file streams to OPFS (memory where OPFS is missing).
  - Hardware codecs are tested first (a few frames) and fall back to software with a warning
    shown during the export; how frames leave WebGL is probed too (`FrameGrabber`).
  - Console debug log under `[immich-video export]`; `?probe&asset=<id>` → "Test decoding".
- **Colour like immich-raw** (`timeline/src/color.ts`, `looks.ts`, `render/src/color.ts`,
  `render/src/shaders.ts`, `ui/ColorPanel.svelte`): Basic (temp, tint, exposure, contrast,
  highlights, shadows, whites, blacks, vibrance, saturation), Looks (9 built-in movie looks with
  amount, made from the same controls, no LUT files), parametric Tone Curve, Color Mixer (8 bands
  × H/S/L in OKLab, immich-raw's maths), Color Grading (3 wheels + global, blending, balance),
  Effects (fade, vignette, moving grain). Older projects' colour still opens (`parseColor`).

## Local test setup

- **Immich:** http://localhost:8089 (`LOCAL_PORT=8090` when 8089 is taken on the host, as on
  2026-12-30; then `IMMICH_URL=http://localhost:8090` for the dev server), `admin@example.com` / `video-editor-local`
  (`docker compose -f deploy/local/compose.yml up -d --build immich-video` after changes).
- **Dev server:** `IMMICH_URL=http://localhost:8089 npm run dev` → http://localhost:5174/immich-video/.
  No API key needed: log in at :8089 first, the cookie works on :5174 too.
  Restart it after changing a package's `exports` in package.json (Vite caches them).
- **4K demo clips** (Big Buck Bunny, CC BY 3.0), in `/projects/demo-videos` and in the local
  Immich album "immich-video samples":
  - 4K30 H.264 `96a8be84-bc9d-484b-938f-1049c9a1bb8b`
  - 4K60 H.264 `42b46e47-156c-4bf8-add2-d43e5ba409e0`
  - 4K30 HEVC `80a7c82f-5cb8-4615-b178-196ed7746bb4`
  - 4K30 portrait (90° rotation flag) `2019e6ad-15c2-4b6a-bb10-5be1c8c8ad23`
- **Test sticker** (512 px PNG, semi-transparent yellow disc with a white ring; the only photo in
  the local Immich, for image overlays): `451a5b36-2557-4b87-99af-3c3b8528c06f`
- **Headless browser tests:** see `docs/development.md` (GPU flags, Firefox notes, setting up
  the browser after a container rebuild). The session's Playwright scripts lived in the
  scratchpad and are gone; they log in with `POST /api/auth/login` and set the
  `immich_access_token` cookie for `localhost`. Older ones they mocked `/api/**` with
  `page.route` (Range requests needed for seeking) and read results with ffprobe.

## Decisions already made (don't reopen)

- **Project storage:** the project lives in Immich **asset metadata** on the anchor asset (the
  first file opened), under the key `immich-video.project`, not in an XML sidecar. An export
  carries `immich-video.render = { anchorAssetId, renderedAt, app }`; the anchor carries
  `immich-video.last-render = { assetId, renderedAt }`.
- **Devices:** every device, including **iOS Safari 26+**. Performance comes first. A separate
  iOS encode path is acceptable only as a last resort.
- **Sound:** per-clip volume, mute and fades; one soundtrack from the device (not stored in
  Immich); mixing = soundtrack volume + per-clip volume ("Original sound" sets all clips).
- **Colour:** follow immich-raw (Lightroom's controls and ranges, OKLab bands and wheels).
  Movie looks are built from those controls, not from third-party LUTs.
- **Repo and install:** a separate repo, installed behind **immich-plugin-loader**
  (`/projects/immich-plugins`) next to immich-raw. The kit moved there (branch
  `feature/plugin-loader`: `packages/kit` deleted, `@immich-frontend-plugins/kit` ^0.1.0 from
  npm).
- **Install:** with the loader (`PLUGINS: immich-video=http://immich-video:80`); the standalone
  container (port 2283, pass-through to Immich) stays for one or two releases.
- **Same stack as immich-raw:** Svelte 5, Vite 8, Vitest, `@immich/sdk` 3.4.0, `@mdi/js`,
  Mediabunny 1.66.0 (pinned exact), AGPL-3.0.

## Next steps, in order

0. **Overlays (text and images on top of the video, for social media edits)** — in progress.
   - **Model** (`timeline/src/overlays.ts`): `project.overlays`, each with its own `start`/`end`
     on the timeline like a soundtrack (doesn't move with the clips), centre `x`/`y` (0..1 of
     the canvas), `size` (fraction of the canvas's short edge: font size for text, width for
     an image), `rotate`, `opacity`, an in and an out animation (none, fade, pop, slide up).
     Text: text, font (one of a few bundled OFL fonts), colour, style (plain, outline, shadow,
     box), box colour, alignment. Image: an Immich asset (its **original**: thumbnails lose PNG
     transparency). Array order = drawing order. `overlayStateAt` gives the animated opacity,
     offset and scale; preview and export both use it.
   - **Render:** an `OverlayRasterizer` draws each overlay once into a bitmap (2D canvas
     `fillText`; cached by content), `FrameRenderer.drawOverlay` composites it as a textured
     quad after the clip layers (not colour-graded). Fonts self-hosted (woff2), awaited before
     the export together with the images.
   - **Export:** draw `overlayStateAt` for each frame before grabbing it.
   - **UI:** a "Text" tab (textarea, font chips, colour swatches, style, alignment, opacity,
     in/out animation; "Add image" through the Add sheet with photos only); overlay lanes
     *above* the clips, as the music lanes below (move, trim, split, delete, snapping); a DOM
     layer on the preview with only the selection box and handles (drag, corner handle or
     pinch to scale and rotate, snap to the centre lines); a 9:16 safe-zone guide (TikTok /
     Reels buttons).
   - **Order:** model → rasteriser + `drawOverlay` (headless check) → export → Text tab →
     timeline lanes → handles and safe zones.
   - **Done: the model** (`timeline/src/overlays.ts`, tested in `overlays.test.ts`): types in
     `types.ts`, `parseOverlay`/`parseOverlays` (also clamp every edit), add text / image,
     update, move, trim, split, duplicate, arrange, remove, `overlayStateAt`, `overlaysAt`,
     `overlayLanes`, `overlayAssetIds`. `parseProject` reads them (older projects: none). The
     lane layout moved to `lanes.ts` (`spanLanes`), shared with `soundtrackLanes`.
   - **Done: drawing and export.** `render/src/overlay-geometry.ts` (box, quad, hit test; tested),
     `render/src/overlays.ts` (`OverlayRasterizer`: text via `fillText` at the target's pixel
     size, photos scaled into a canvas, LRU of 32; `loadOverlayFonts`, `OVERLAY_FONT_FACES`),
     `FrameRenderer.drawOverlays` (own program and VAO on texture unit 3, premultiplied upload,
     textures kept by overlay id). Fonts: Inter 700, Bebas Neue, Playfair Display 700,
     Caveat 700, Anton (`@fontsource/*` 5.3.0, latin + latin-ext, `apps/editor/src/lib/fonts.ts`,
     registered as `immich-video <family>`; loaded only once the project has text). Photos:
     `lib/overlay-images.svelte.ts` (the original, else the full-size preview; ≤ 3840 px). The
     preview draws overlays after the frame; the export loads fonts and photos
     (`ExportSources.fonts`, `overlayImage`) and draws them on every frame. Checked headless in
     Chromium (all styles and fonts, umlauts, emoji fallback, rotation, transparency).
   - **Done: the Text tab** (`ui/OverlayPanel.svelte`, tab `text` in `ToolPanel`): list of the
     overlays (top first, each text in its font), Add text / Add photo at the playhead, and for
     the selected one: duplicate, front, back, delete; textarea; font chips; style and
     alignment; colour and accent swatches (+ colour picker); size, left–right, top–bottom,
     rotate, opacity; in/out animation and length; Starts here / Ends here / Move here.
     `App.svelte`: `selectedOverlayId`, `selectOverlay` (seeks to where it is fully in when it
     isn't showing), Delete removes the selected overlay on the Text tab, the keyboard shortcuts
     ignore textareas. New texts go where no other overlay shows then (`freeY`). The Add sheet
     has a `photos` mode (photos only, "Any date" first; `nearbyAssets(…, photos)`).
     Checked in the real editor against the local stack (headless Chromium on the GPU, desktop
     and phone width): two texts and a PNG sticker added, then a 5 s 4K export downloaded;
     frames at 0.1 / 1.5 / 4 s show the pop, the slide, the sticker's transparency and the
     overlays' end, as in the preview. **Not yet: Firefox, Safari / iOS (keyboard over the
     textarea), by hand.**
   - **Done: handles on the preview** (`ui/OverlayHandles.svelte`, a layer over the canvas in
     `Preview.svelte`; the box shows on the Text tab): tap an overlay to select it (selected
     first, then from the top; also from other tabs, which switches to Text), tap elsewhere to
     play/pause (the canvas's old click); drag to move (snaps to the centre lines, pink guides);
     corner handles scale; the round handle on a stick turns (snaps to 45° steps; goes under the
     box near the top edge); two fingers scale, turn and move together. One undo step per
     gesture (`ogesture:<id>:<n>` keys). Helpers `angleOf`, `snapAngle`, `snapTo` in
     `overlay-geometry.ts` (tested); `OverlayRasterizer.box(o, state, w, h)`. Checked headless
     with mouse and CDP touch (move, snap, scale, rotate, undo, pinch, tap to play); **not by
     hand or on a real phone yet**.
   - **Done: whole length and typing on the picture.** New texts and photos show over the whole
     video (`addTextOverlay(project, id, text?, span?)`, `addImageOverlay(project, image, id,
     span?)`; span defaults to 0..project end).
     Double-click / double-tap a text on the preview to type in it: a transparent `<textarea>`
     inside the rotated box, same font, size, line height (`TEXT_LINE`) and padding
     (`TEXT_PAD`), letters invisible so the renderer's text shows with the caret and selection
     on top; focused synchronously in the tap (`flushSync`) so phones show the keyboard; the
     default "Text" is selected to be replaced; Escape, blur or a tap outside ends it (that tap
     doesn't play). Checked headless (mouse double-click, CDP touch double tap, selection lines
     up with the drawn lines); **not on iOS / Android yet** (keyboard, caret).
   - **Done: overlay lanes in the timeline** (`Timeline.svelte`): lanes above the clips
     (`overlayLanes`, lane 0 lowest; the clips move down as lanes are added). A text's bar shows
     its first line, a photo's its thumbnail; lighter ends for the in/out animations, dark past
     the project's end. Tap selects (Text tab; the clip and song are then not shown selected);
     drag the selected one to move, its ends to trim; both snap to cuts, the playhead, songs and
     other overlays (songs now snap to overlays too). Scissors split the selected overlay on the
     Text tab. "Add text" on the empty lane. Tapping a clip leaves the Text tab. Selecting the
     already selected overlay doesn't seek (the click that ends a drag). Keys `omove:<id>`,
     `otrim:<id>:<edge>`: one undo step per drag.
   - **Done: safe-zone guide** (`safeZone`, `SOCIAL_SAFE_ZONE` in `render/src/overlay-geometry.ts`,
     tested): on the Text tab, canvases narrower than 0.7 of their height get a dashed frame with
     the outside dimmed and "TikTok / Reels buttons" in the bottom band (insets top 11 %, right
     13 %, bottom 22 %, left 6 %: a rough union of the apps' guides).
   - Both checked headless in Chromium against the local stack (desktop and phone width with
     touch: select, trim, move, undo, split, add on the empty lane; no console errors);
     **not by hand or on a real phone yet**.
   - **Done: overlays follow the end.** `followProjectEnd(before, after)` (tested), applied in
     `App.commit`: an overlay that reached the end keeps reaching it when the video gets longer or
     shorter (not one whose end the edit changed itself; never below MIN_CLIP). New photos get a
     free spot (`freeY`) like texts.
   - **Next (maybe):** a way to turn the safe-zone guide off.
   - **Left out:** keyframed motion, auto-captions, sticker library, templates, per-word
     captions, overlays that stick to a clip.
   - **Check early:** `OffscreenCanvas` 2D text with loaded fonts in a worker on iOS (for the
     export worker); cap a large PNG's decoded size at the canvas size.
1. **Colour:** try the custom looks by hand (import, preview, export, another browser).
   Open points:
   - texture / clarity / dehaze need blurred passes (immich-raw's band split) — left out.
2. **Export, still open:**
   - ~~run it in a worker~~ done: `runExport` (media/src/export-run.ts) prepares the photos,
     overlay photos and decoded music on the page (`decodeMusic`: OfflineAudioContext isn't in
     workers), sends them with absolute URLs to `export-worker.ts`, which checks OffscreenCanvas
     WebGL 2, WebCodecs and (with texts) `self.fonts`, else answers `unsupported` and the page
     runs `exportProject` itself (also when the worker script fails to load). Progress, fallback
     notes, errors and cancel go over messages (`export-protocol.ts`); the worker holds the OPFS
     file until `release`. Checked headless: worker export with a title (fonts) and a song, the
     page fallback (`Worker` removed), cancel (OPFS emptied), an error shown in the sheet. **Not
     on Safari/iOS yet** (fonts in workers there are the open question). The sound mix is still
     held in memory (~23 MB per minute);
   - Safari/iOS: AAC config (`aacLcAudioSpecificConfig`, WebKit 302253), OPFS `createWritable`;
   - variable-frame-rate phone videos;
   - ~~option to decode Immich's playback copy~~ done: `ExportSettings.source` ('fast', the
     default, or 'original'), `ExportSources.copyUrl`, `copyIsEnough` (settings.ts, tested: the
     copy's area × each crop's ≥ the output's, 8 % slack). Checked headless: 4K HEVC at 720p reads
     the 720p copy (2 min in 25 s); at 1080p the copy is too small and the original is read; a 4K
     H.264 asset's "copy" is the original itself (Immich doesn't transcode it). **Speed gain on a
     decodable original not measured yet** (try a 4K H.264 with Immich's transcode policy "all");
   - remember a failed hardware decoder per browser; encode speed test in `?probe`.
3. **Phase 1 device tests** (`docs/roadmap.md`): `?probe` on an iPhone over HTTPS, cuts on iOS.
4. **Phase 3 UX.** Done, all checked headless (mouse and CDP touch), **none by hand or on a real
   phone yet**:
   - **Drag to reorder:** press and hold a clip (450 ms finger, 300 ms mouse), then drag;
     `reorderIndex` in ops.ts (tested); ghost under the finger, drop line, edge scrolling,
     `navigator.vibrate`; touchmove is prevented while lifted so the strip doesn't scroll. Check
     iOS long-press callouts.
   - **Trim snapping:** `trimTargets` in ops.ts (tested): the frame under the playhead as it was
     when the trim began, and for the end songs' and overlays' ends; pink line, vibrate. The
     transition button beside a selected clip moved from 22 to 44 px: its target covered the
     middle of the end handle.
   - **Crop handles:** "Crop on the picture" in the Crop tab, `ui/CropHandles.svelte` (ported from
     immich-raw's CropOverlay), `dragCrop` in render/src/geometry.ts (tested in `crop.test.ts`).
     While cropping, the preview draws that clip with the whole frame and no straighten (`lookOf`
     in Preview.svelte) and no overlays; "Video's shape" (App state, default on) keeps the canvas's
     shape. Handles sit inside the box (at the picture's edge, outside ones were cut off or under
     the transport). The crop is in the flipped picture (the shader mirrors after cropping), so it
     maps straight onto the view; checked with a flipped clip. Open: the box isn't straightened
     (the view shows the picture before straightening, with a hint).
   - **Missing clips:** `open()` checks the project's assets (`projectAssetIds` in stored.ts, now
     with photo overlays; `goneAssets`/`assetGone` in api.ts: Immich answers 400 for a deleted
     asset; 403/404 or `isTrashed` count too, network errors don't). `Opened.missing`; a banner
     with "Remove" (`removeMissing` in timeline/src/missing.ts, tested: never removes every clip),
     striped clips and photo bars on the timeline, Export refuses until the clips are gone.
     Checked with the stored project mocked to hold a clip and a sticker of a non-existent asset.
   - **Filmstrip:** `filmTiles` (timeline/src/filmstrip.ts, tested) lays tiles along each video
     clip; `Filmstrip` (apps/editor/src/lib/filmstrip.svelte.ts) decodes them from the playback
     copy, `filmstrip-reader.ts` (lazy chunk, 2 kB + Mediabunny's shared chunk). Mediabunny finds
     the packets; our own VideoDecoder decodes exactly those (CanvasSink decoded ahead and read
     ~10× the bytes). Pass 1 key frames (one packet each); pass 2 exact frames only where tiles
     in range would repeat a key frame, at most 4 MB of packets past the key (sizes checked with
     `metadataOnly` first). Range requests capped at 1 MiB (`chunkedFetch`: Mediabunny asks
     `bytes=N-` and aborts, but a fast server has sent much more by then). Key times are rounded
     to µs: `SLACK` in the reader, or `getKeyPacket` lands on the previous key and decodes a whole
     GOP. Measured on the 2-min 720p test copy (12.5 Mbit/s, key frames 8 s apart): ~10 MB for
     the overview, ~20 MB after zooming in (was 1.1 GB with CanvasSink). Paused while playing.
     Not yet tried: rotated phone videos (drawn with `track.rotation`), phones.
   - **The playhead follows the frame** on tool edits and undo/redo (`followTime` in ops.ts,
     tested; `following()` in App.svelte): a speed, a photo's length, a transition. Checked
     headlessly: 10 s at 1× → 5 s at 2× → 20 s at 0.5×, same picture; undo/redo back.

## Pitfalls already found

- **Firefox Snap on Ubuntu:** its WebCodecs hardware decoder fails on every video
  ("EncodingError: The given encoding is not supported."); the non-Snap Firefox on the same
  machine works. The export falls back to software and says so.
- **Chromium on some desktop GPUs refuses `new VideoFrame(imageBitmap)`** from a WebGL canvas
  ("Failed to construct 'VideoFrame'"); headless Chromium doesn't. `FrameGrabber` (export.ts)
  probes four ways with a magenta test frame and keeps the first that works.
- **`isConfigSupported` can say yes and the codec still fail on the first frame:** test with
  real frames before trusting it (`workingEncoder`, `workingDecoder`).
- **Svelte effects that call into `Player` must wrap the call in `untrack()`** (it reads `time`
  every frame). An effect that writes state its own `$derived` inputs depend on loops — key it
  on a primitive (see the codec probe in `ExportSheet.svelte`).
- **Don't call `init()` from `@immich/sdk`.** It sends an empty `x-api-key` header.
- **`crypto.randomUUID` only exists on HTTPS.** Use `lib/id.ts`.
- **Use WebAudio for volume:** iOS ignores `HTMLMediaElement.volume`. The `AudioContext` is
  created on the first Play tap.
- **The preview plays Immich's transcoded copy** (upright H.264); the export decodes the
  originals (rotation flag handled by Mediabunny's `CanvasSink`).
- **Times are integer microseconds everywhere.** Convert only at the edges.
- **Keep projects out of deep `$state`:** a proxied project breaks `structuredClone` in
  `effectiveColor` (DataCloneError in Preview's effect). History and the draft offer use
  `$state.raw`.
- **A new field older editors would silently drop on save** (as 0.1.0 drops overlays) needs a
  `PROJECT_VERSION` bump: older editors then see the project as 'newer' and leave it alone.
- **Shell:** `pkill -f <pattern>` / `pgrep -f … | xargs kill` can match and kill its own shell
  (exit 144); match with a bracket trick (`pgrep -f "vit[e]"`).

## Map

- `README.md`: what it is, features (linking the user guides), quick install.
- User guides (like immich-raw's, no screenshots yet): `docs/getting-started.md`, `editing.md`,
  `colour.md`, `text.md`, `sound.md`, `export.md`, `mobile.md`, `installation.md`. Update them
  with UI changes.
- `docs/architecture.md`: packages, project model, preview, export.
- `docs/roadmap.md`: the checklist.
- `docs/development.md`: dev server, local stack, headless GPU, debugging exports.
- `docs/plugin-contract.md`: a link to the contract in immich-plugins.
- The sibling repo `/projects/immich-raw`: the reference for the Immich API, saving, stacking,
  colour maths (`packages/pipeline/src/color/look.ts`, `shaders.ts`) and LUTs.
