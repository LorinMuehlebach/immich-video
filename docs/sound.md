# Sound and music

## A clip's own sound

The **Audio** tab works on the selected video clip (photos have no sound):

- **Sound on / Muted;**
- **Volume:** 0–200 %;
- **Fade in** and **Fade out:** up to 5 s, or half the clip.

On the timeline, under each clip, its sound is drawn as a waveform, shaped by its volume, fades and
transitions; a video without sound says **no sound**. To draw it, the editor reads each video's
sound once from Immich (about the size of Immich's playback copy) and keeps the waveform in this
browser, so it shows straight away next time. It doesn't read videos over 300 MB, or on a
connection the browser marks as metered or slow (data saver, mobile data); those clips show their
level as a line instead, as they do while the waveform loads. Tap the sound to select the clip and
open the Audio tab. The selected clip's sound has a **knob in each top corner**: drag one inwards to
add a fade, back to the corner to remove it; double-tap a knob to switch its fade on or off.

Transitions carry over to the sound: a dissolve crossfades the two clips' sound, a dip to black
or white fades it out and back in.

## Music

Songs come from your device (an MP3, M4A, WAV, or any audio file your browser plays). Immich doesn't
store audio files, so they aren't uploaded.

**Add music** on the empty music lane, or in the **Music** tab, picks a file and puts it on a lane
under the clips, at the playhead (at the start when the playhead is at the end). Each song can be
anywhere; songs that overlap go on separate lanes.

On the timeline:
- **tap** a song to select it (the Music tab opens on it);
- **drag** the selected song to move it. It snaps to cuts, the playhead and the other songs;
- **drag its ends** to trim it;
- **the scissors** (or `S`) split it at the playhead;
- **the knobs** in its top corners are its fades, as for a clip's sound;
- Delete / Backspace removes it.

The **Music** tab lists the songs with their times. For the selected one:
- **Volume:** 0–200 %;
- **Start in song:** where in the song it starts playing (skip an intro);
- **Fade in** and **Fade out;**
- **⇄** replaces it with another file, keeping its place, length and fades; the bin removes it.

![The Music tab with a song selected; on the timeline, the clips' sound at 40 % and the song with its waveform and fades](images/sound/music.jpg)

### Mixing with the clips

**Original sound** at the bottom of the Music tab sets every clip's volume at once, for example to
30 % to keep the voices quiet under the music, or 0 % for music only. Single clips can still be set
in the Audio tab.

### Songs on another device

This browser keeps the song files, by name and size, so a song is found again in every project you
open here. On another device or browser, the song shows as **not here** and plays silent; tap
**Pick “…”** in the Music tab and choose the same file on that device. An export stops with an
error while a song isn't on the device: pick it, or remove the song.
