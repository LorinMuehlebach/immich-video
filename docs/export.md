# Export

**Export** at the top renders the project into an MP4, in your browser. It decodes the original
files from Immich (not the smaller playback copies), applies the crops, colours, texts, transitions
and sound, and encodes the result with your device's hardware encoder where there is one.

Exporting needs **HTTPS** (or `localhost`): browsers give a page their video encoders only there.

## What will be made

The sheet shows the **Length**, the **Size** (pixels and frame rate) and the **File**: codecs, an
estimate of its size and the bitrate.

### Options

Folded under **Options**; the choices are remembered on this device.

- **Video format:**
  - **H.264:** plays everywhere (the default);
  - **HEVC:** smaller; Apple devices and most phones;
  - **AV1:** smallest; newer devices, slow to encode;
  - **VP9:** small; browsers and Android, not QuickTime.

  Codecs your browser can't encode at this size are greyed out.
- **Quality:** **Small file**, **Medium**, **High** (the default) or **Best.**
- **Resolution:** the project's size, or smaller: 2160p, 1440p, 1080p, 720p, 480p. A 4K project
  exported at 1080p is about a quarter of the file size, and quicker.
- **Frame rate:** the project's (the anchor's), or 24, 25, 30, 50, 60 fps.
- **Sound:** AAC (plays everywhere), Opus, or **No sound.**
- **Use hardware decoding and encoding:** on by default; faster. Turn it off if exports fail or
  look wrong.
- **Read Immich's smaller copies when they are big enough:** on by default. Immich keeps a
  playback copy of most videos (by default 720p H.264). When that copy has enough pixels for the
  chosen resolution (taking crops into account), the export reads it instead of the original,
  which is much quicker, above all for 4K or HEVC originals. Turn it off to always read the
  originals.

![The Export sheet with the options open](images/export/export.jpg)

## Where it goes

- **Save to Immich:** the MP4 is uploaded and gets the anchor's date and place, and goes into its
  albums. It is stacked in front of the anchor. A previous export of this project moves to Immich's
  trash. The project is saved too, so it matches the export.
- **Download:** an MP4 on this device, named after the anchor.

Press **Export**. The sheet shows each stage (opening the videos, mixing the sound, rendering,
finishing the file, uploading) with a progress bar and **Cancel**. At the end, **Open it in Immich**
goes to the new video.

## How long it takes

About as long as the video, or longer on phones. It depends on the device, the codec and the size.

- **On a computer:** you can switch to another tab; the progress shows in the tab's title
  ("42 % · Exporting"). Keep the tab open.
- **In Immich installed as an app** (added to the home screen, or installed from the browser):
  the progress also shows as a notification, with a bar, the percent and the stage, and at the
  end whether the export worked. The first export asks to allow notifications; tapping the
  notification brings the editor back.
- **On a phone or tablet:** keep the page in front and the screen on. Switching to another app or
  tab, or locking the screen, pauses the export. The editor keeps the screen on while it exports.

## When something goes wrong

The sheet tells you what happened:
- **The hardware encoder or decoder failed:** the export carries on in software (slower) and says
  why. If the result looks wrong, turn off hardware decoding and encoding under Options.
- **"This browser can't encode sound":** the video is silent. Try another browser.
- **A custom look isn't in this browser:** the export leaves it out and says so; import the
  `.cube` file again ([Colour](colour.md)).
- **"The music file … isn't on this device":** pick the song on this device, or remove it
  ([Sound and music](sound.md#songs-on-another-device)).
- **"This browser can't encode video":** no WebCodecs; usually the page isn't on HTTPS, or the
  browser is too old.

`/immich-video/?probe` shows what this device can encode and decode
([Phones, tablets and laptops](mobile.md#device-check)).
