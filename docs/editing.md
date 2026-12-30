# Cutting, crop and format

## The timeline

The playhead is the line in the middle of the timeline; it stays there, and the timeline moves
under it.

- **Move through the video:** swipe the timeline sideways (with momentum on phones), or drag it with
  the mouse. Pressing play makes the timeline follow the playhead.
- **Zoom:** pinch with two fingers, or Ctrl/⌘ + mouse wheel.
- **Step one frame:** the ⏮ and ⏭ buttons next to play, or ← and → (also `,` and `.`).

From top to bottom the timeline shows:
- **the text lanes,** with the texts and photos over the video ([Text and photos](text.md));
- **the clips,** each a strip of its frames. They fill in from Immich's playback copy over a few
  seconds; zoomed in, they show each moment exactly where the video allows it (Immich's copies
  only have a whole picture every few seconds, the frames in between are decoded from it). The
  strip waits while the video plays;
- **each clip's own sound,** drawn as its waveform, with its fades ([Sound and music](sound.md));
- **the music lanes,** with the songs you added.

## Clips

**Tap a clip** to select it. The selected clip is outlined, and the tool tabs (Clip, Crop, Colour,
Audio) work on it.

- **Split:** put the playhead where the cut should be and press the scissors (or `S`). When a song
  is selected, the scissors split the song instead; on the Text tab, the selected text or photo.
- **Trim:** drag the handles at the ends of the selected clip. The picture shows the frame at the
  edge you are dragging. Trims land on whole frames. They snap to the frame that was under the
  playhead (move the playhead to where the clip should start or end first), and the end also to
  where songs and texts start and end: a pink line shows it, and Android phones buzz briefly.
- **Reorder:** press and hold a clip until it lifts (a short buzz on Android), then drag it
  sideways; a blue line shows where it will go. Near the edge of the timeline it scrolls. The ◀
  and ▶ arrows in the **Clip** tab also move the selected clip one place.
- **Delete:** the bin in the **Clip** tab, or Delete / Backspace. The last clip can't be deleted.
- **Add more:** **+** next to the time ([Getting started](getting-started.md#adding-more-clips)).

### Speed

The **Clip** tab has the speed of a video clip: 0.25×, 0.5×, 0.75×, 1×, 1.5×, 2×, 3× or 4×. The
clip gets shorter or longer on the timeline, and the playhead moves with it, so the preview keeps
showing the same moment (also when a photo's length or a transition changes, and on undo). The
sound keeps its pitch, in the preview and in the export.

### Photos

A photo is a still clip. **Show for** in the **Clip** tab sets how long it shows (0.5 to 15 s, 3 s
when added). Photos have no sound. Their crop, rotation and colour work as for videos.

## Transitions

Each cut between two clips has a small button on the timeline. Tap it to pick how one clip goes
into the next:

- **Cut:** straight from one to the next (no transition);
- **Dissolve:** the clips blend into each other;
- **Black** or **White:** the picture dips to black or white and comes back on the next clip.

**Duration** sets the length (0.1 to 3 s). The two clips overlap for that time, so the video gets a
little shorter. **Apply to all cuts** puts the same transition on every cut; with **Cut** picked
the button reads **Remove all transitions**.

![The transition menu on a cut: Cut, Dissolve, Black, White and the duration](images/editing/transition.jpg)

## Crop, rotate and the video format

The **Crop** tab works on the selected clip, except for **Video format**, which is the whole video's.

- **Rotate** left or right by 90°, and **Flip** the clip as in a mirror.
- **Straighten:** ±45°. The picture zooms in just enough that no black corners show.
- **Crop this clip:** the largest centred crop of the clip in that shape: **Original** (no crop),
  **16:9**, **9:16**, **1:1** or **4:5**.
- **Crop on the picture:** the picture shows the whole clip with the crop as a box (before
  straightening). Drag inside the box to move it, a handle on its corners or edges to resize it.
  With **Video's shape** locked (the default), the box keeps the shape of the video format, so the
  clip fills the frame; unlock it for any shape. **Done** (or Escape) shows the result again.
  Each drag is one undo step.
- **Video format:** the shape of the exported video. **16:9** for TVs and YouTube, **9:16** for
  phones, Reels, TikTok and Stories, **1:1** or **4:5** for feeds; **Original** is the shape of the
  anchor (after its rotation and crop). The size keeps its long edge.

A clip whose shape differs from the video's format is shown whole, with black bars. To fill the
frame instead, crop the clip to the same shape as the format.

![The Crop tab: rotate, flip, straighten, the crop shapes and the video format](images/editing/crop.jpg)

## Clips whose file is gone

When a project opens, the editor checks that every video and photo it uses is still in Immich. If
one was deleted or moved to the trash, a yellow bar at the top says so, its clips are striped on
the timeline, and the export waits until they're gone: **Remove** takes those clips and photos
out of the project (one undo step). A video restored from Immich's trash comes back on the next
open. If every clip's file is gone, add other clips first.

## Undo, redo and saving

Every change can be undone: the arrows at the top, Ctrl+Z / ⌘Z to undo, Ctrl+Shift+Z or Ctrl+Y to
redo. Dragging a slider or a handle is one step. The undo history lasts while the editor is
open; it isn't saved with the project. **Save** stores the project in Immich, and unsaved changes
are kept in this browser until then ([Getting started](getting-started.md#3-save)).

## Keyboard shortcuts

| Key | What it does |
|---|---|
| Space or `K` | Play / pause |
| ← / → (or `,` / `.`) | One frame back / forward |
| Shift + ← / → | One second back / forward |
| `S` | Split at the playhead (the selected song, or the clip) |
| Delete / Backspace | Delete the selected clip, song, or (on the Text tab) text or photo |
| Ctrl/⌘ + Z | Undo |
| Ctrl/⌘ + Shift + Z, Ctrl + Y | Redo |
| Ctrl/⌘ + S | Save |

The shortcuts don't fire while you type in a text field.

### Sliders

Every slider works like immich-raw's:
- **double-click or double-tap** its label or track to reset it;
- **click the value** to type one;
- with the slider focused, the arrow keys move it, **Shift + arrows** ten times as far.
