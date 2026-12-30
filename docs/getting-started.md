# Getting started: from Immich to the editor and back

immich-video adds two buttons to Immich. The video opens in the editor in your browser, and your
finished video goes back into Immich as an MP4 next to the original.

## 1. Open a video in Immich

There are two ways in:

- **Edit video:** open a video in Immich's viewer and press **Edit video** in its toolbar. The
  editor opens with that video as the first clip. The button shows on videos only; photos join a
  project through **Make a video** or the editor's **+** button.
- **Make a video:** select several videos and photos in Immich's timeline or an album, then press
  **Make a video** in the bar at the top. The editor opens with all of them on the timeline, in the
  order they were taken.

![The Edit video button in Immich's viewer (outlined in red)](images/getting-started/immich-button.jpg)

The video you start from (for **Make a video**: the earliest one you selected) is the project's
*anchor*. The project belongs to it: open the anchor with **Edit video** again later and the project
is still there. If the anchor already has a project, **Make a video** adds the selection to its end.

## 2. Edit

The screen has four parts:

- **At the top:** ✕ (back to Immich), the file name, undo and redo, **Save** and **Export**.
- **The picture,** with the transport under it: **+** to add clips, the time, previous frame,
  play/pause, next frame, and the scissors to split at the playhead.
- **The timeline:** the clips, their sound, and the music lanes. The playhead stays in the middle;
  swipe the timeline under it.
- **The tools,** in tabs: **Clip**, **Crop**, **Colour**, **Audio**, **Text** and **Music**.

![The editor on a laptop: the picture, the transport, the timeline and the Colour tab](images/editor.jpg)

On a phone the picture stays at the top and the timeline and tools scroll under it. On a laptop or
a tablet held sideways the tools are in a column on the right.

What you can do: [Cutting, crop and format](editing.md), [Colour](colour.md),
[Text and photos](text.md), [Sound and music](sound.md).

### Adding more clips

**+** (left of the time) opens a sheet with the videos and photos taken around the anchor's date:
± 3 days at first, or pick ± 1 day, ± 2 weeks, ± 3 months or **Any date** at the top. Tap
thumbnails to pick them; the numbers show the order they will go in. **Add** puts them after the
selected clip.

![The Add sheet with two videos picked](images/getting-started/add-clips.jpg)

## 3. Save

**Save** (Ctrl+S / ⌘S) stores the project in Immich, in the anchor's metadata. It reads **Saved**
when there is nothing new to store. The project holds your cuts, colours, texts and the names of
the songs; the clips themselves stay where they are in Immich, unchanged.

Closing the editor (✕) or the tab with unsaved changes asks first.

**Unsaved changes are kept in this browser** as you work, so nothing is lost when the tab closes
or a phone drops the page in the background. Next time you open the project here, a bar offers
**Restore** (the changes come back, not yet saved) or **Discard**. Saving clears them.

**The same project on two devices or tabs:** if it was saved somewhere else after you opened it,
**Save** asks before replacing that version with yours. Say no, and your changes stay in this
browser until you save.

**A project the editor can't read** is left alone, never replaced:
- saved by a **newer version** of the editor: reload the page (or update immich-video on the
  server) to get that version;
- **damaged:** the editor says so and offers **Start over**, which replaces it when you save.

Songs from your device are not uploaded to Immich (Immich doesn't take audio files). The project
remembers which song goes where, and this browser keeps the file; on another device you pick the
same file again ([Sound and music](sound.md#songs-on-another-device)).

## 4. Export

**Export** renders the video in your browser and saves it into Immich, stacked in front of the
anchor with the same date, place and albums, or downloads it. Exporting also saves the project, so
the two match. See [Export](export.md).

## 5. Back in Immich

The export is in front of the anchor's stack. Its **Edit video** button opens the project it was
made from, not the export itself, so you can change something and export again. A new export of the
same project replaces the previous one, which goes to Immich's trash.

## Next

- [Cutting, crop and format](editing.md): the timeline, clips, transitions, keyboard shortcuts.
- [Colour](colour.md), [Text and photos](text.md), [Sound and music](sound.md).
- [Export](export.md): formats, quality and what to expect on a phone.
- [Phones, tablets and laptops](mobile.md).
