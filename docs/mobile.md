# Phones, tablets and laptops

immich-video is built for phones first, and fits the screen it is on:

- **Phones, and tablets held upright:** the picture and the play controls stay at the top; the
  timeline and the tools scroll under them. The tool tabs stay in view as you scroll. The picture
  takes the height the video's shape needs, at most half the screen, so a landscape video leaves
  more room for the tools than a portrait one.
- **Laptops, and tablets held sideways** (900 px wide or more): the picture with the timeline under
  it, the tools in a column on the right.

<img src="images/mobile/phone.jpg" width="300" alt="On a phone: the picture and transport at the top, the timeline and the Clip tab under them">
<img src="images/mobile/phone-colour.jpg" width="300" alt="On a phone: the Colour tab, scrolled up under the picture">

## Touch

- Swipe the timeline to move the playhead; pinch it to zoom.
- Tap a clip, a clip's sound or a song to select it; drag its handles and knobs.
- Trim handles, fade knobs and the handles of texts and photos are finger-sized.
- Two fingers move, scale and turn a text or photo; double-tap a text to type in it.
- Double-tap a slider to reset it.

## Browsers

| Browser | Version |
|---|---|
| Chrome / Edge | current versions |
| Firefox | current versions (not the Snap package on Ubuntu: its hardware decoder fails, so exports fall back to software) |
| Android Chrome | current versions |
| Safari | 26+, on iOS and macOS |

Exporting needs HTTPS ([Export](export.md)). Safari and Android are not fully tested yet
([roadmap](roadmap.md)).

## Device check

Open `<your-immich>/immich-video/?probe` on a device to see what it can do:
- whether it has WebCodecs, and which codecs it can encode and decode (H.264, HEVC, AAC, Opus);
- its graphics card, and whether the renderer draws correctly on it;
- what an export would use.

Add `&asset=<video id>` and press **Test decoding** to try decoding one of your videos.
