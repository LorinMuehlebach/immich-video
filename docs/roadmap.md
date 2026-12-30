# Roadmap

What is still open. Everything that is built is described in the user guides
([README](../README.md#features)).

## Device tests

Run `/immich-video/?probe` on each device (over HTTPS), then export there.

Devices: an iPhone with Safari 26, an Android phone with Chrome, a Mac with Safari.

- [ ] Export a 30 s 1080p iPhone HEVC clip with a colour change and AAC audio. Measure speed
      and peak memory.
- [ ] Check whether Safari's AAC `decoderConfig.description` is still wrong (WebKit 302253) and
      that the AAC config fix works there.
- [ ] Safari: OPFS `createWritable`, and fonts in the export worker (texts).
- [ ] Play a cut between two different videos on iOS: does it stall, and does the WebAudio gain
      apply? Do songs that start later play (each audio element is unlocked by the Play tap)?
- [ ] Touch on a real phone: drag to reorder (iOS long-press callouts), trims, crop handles,
      text handles and pinch, typing on the picture (keyboard and caret), music lanes.
- [ ] Export progress as a notification in Immich installed as an app (phone and desktop).
- [ ] A portrait iPhone video in Firefox.

## Editing

- [ ] Ken Burns: a slow zoom or pan over a photo (in progress).
- [ ] Custom crop: a shape of your own (e.g. 3:2, 21:9, typed in) for a clip's crop and the video
      format, besides Original, 16:9, 9:16, 1:1 and 4:5.
- [ ] Straighten in the crop handles (the box isn't straightened yet).
- [ ] A way to turn the safe-zone guide off.
- [ ] Texture / clarity / dehaze (need blurred passes, as immich-raw's band split).

## Export

- [ ] Keep the sound mix out of memory (now about 23 MB per minute).
- [ ] Remember a hardware decoder that failed, per browser.
- [ ] An encode speed test in `?probe`.
- [ ] Measure the speed gain of the fast source (Immich's playback copy) on a decodable original.

## Data use

- [ ] The filmstrip honours Data Saver and cellular connections, as the waveforms do.
- [ ] Collect the clips' waveforms from the preview's own playback (no extra download).

## Not planned

Auto-captions, a sticker library, templates, per-word captions, overlays that stick to a clip,
keyframed motion of texts and photos.
