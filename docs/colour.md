# Colour

The **Colour** tab follows immich-raw's panels, which follow Lightroom's: the same controls, the
same ranges. It works on the selected clip. Two buttons under it:

- **Reset:** the clip back to its original colour;
- **Apply to all clips:** every clip gets this clip's colour settings.

Colour changes pause playback, since each one redraws the picture.

The tab has six sections. A dot on **Looks** shows that the clip has one.

## Basic

- **Temperature** and **Tint:** white balance, from blue to yellow and from green to magenta.
- **Exposure** (±5 EV) and **Contrast.**
- **Highlights, Shadows, Whites, Blacks:** the brightness of each tonal range.
- **Vibrance** (boosts dull colours more than strong ones) and **Saturation.**

## Looks

Nine movie looks, each a ready set of the controls in this tab, not a LUT file:
**Blockbuster**, **Warm film**, **Faded**, **Bleach bypass**, **Golden hour**, **Cool**,
**Day for night**, **Noir** and **Vintage**. Each one is shown as a thumbnail on the clip's frame
at the playhead, with your other settings. **None** takes the look off.

![The Looks section: each look drawn on the clip's frame, Golden hour picked](images/editor.jpg)

**Amount** (0–100 %) sets how strongly the picked look applies. A look works under your own
settings: the other sections still change the picture on top of it.

### Custom looks (.cube LUTs)

**Import .cube** reads 3D LUT files (several at once), from your camera maker, a colourist or a LUT
pack. They show under **Custom looks** and work like the movie looks, with an Amount.

- Custom looks stay in this browser; the project remembers which one a clip uses. On another device
  or browser, import the same file again. Until then the clip shows as "not in this browser", and an
  export leaves the look out and says so.
- **×** on a custom look removes it from this browser.

## Curve

A tone curve by region: **Highlights** (the brightest parts), **Lights** (light midtones),
**Darks** (dark midtones) and **Shadows** (the darkest parts).

## Mixer

The Color Mixer: eight colour bands (red, orange, yellow, green, aqua, blue, purple, magenta). Pick
**Hue**, **Saturation** or **Luminance** at the top, then move a band's slider: shift the hue of
the greens, make the blue sky deeper, brighten skin tones.

## Grading

Color Grading: a colour for the **Shadows**, **Midtones**, **Highlights**, or the whole picture
(**Global**). For each: **Hue**, **Saturation** and **Luminance**. **Blending** sets how much the
three ranges overlap, **Balance** moves the line between shadows and highlights. A classic: teal in
the shadows, orange in the highlights.

![The Grading section](images/colour/grading.jpg)

## Effects

- **Fade:** lifts the blacks, for a washed-out film look.
- **Vignette:** darker (or lighter) corners.
- **Grain:** film grain that moves from frame to frame. It makes the file bigger at the same
  quality.

Texts and photos over the video ([Text and photos](text.md)) are not coloured by these settings.
