// The overlay fonts' files (OFL-1.1, from Fontsource), bundled with the editor: no requests to
// font services, so they work on an Immich without internet access. Latin and Latin Extended
// only; other scripts and emoji use the system's fonts.
import { loadOverlayFonts, type OverlayFontFile } from '@immich-video/render';
import interLatin from '@fontsource/inter/files/inter-latin-700-normal.woff2?url';
import interExt from '@fontsource/inter/files/inter-latin-ext-700-normal.woff2?url';
import bebasLatin from '@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff2?url';
import bebasExt from '@fontsource/bebas-neue/files/bebas-neue-latin-ext-400-normal.woff2?url';
import playfairLatin from '@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff2?url';
import playfairExt from '@fontsource/playfair-display/files/playfair-display-latin-ext-700-normal.woff2?url';
import caveatLatin from '@fontsource/caveat/files/caveat-latin-700-normal.woff2?url';
import caveatExt from '@fontsource/caveat/files/caveat-latin-ext-700-normal.woff2?url';
import antonLatin from '@fontsource/anton/files/anton-latin-400-normal.woff2?url';
import antonExt from '@fontsource/anton/files/anton-latin-ext-400-normal.woff2?url';

// Fontsource's ranges, the same for all five.
const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

export const FONT_FILES: readonly OverlayFontFile[] = [
  { font: 'sans', url: interLatin, unicodeRange: LATIN },
  { font: 'sans', url: interExt, unicodeRange: LATIN_EXT },
  { font: 'condensed', url: bebasLatin, unicodeRange: LATIN },
  { font: 'condensed', url: bebasExt, unicodeRange: LATIN_EXT },
  { font: 'serif', url: playfairLatin, unicodeRange: LATIN },
  { font: 'serif', url: playfairExt, unicodeRange: LATIN_EXT },
  { font: 'hand', url: caveatLatin, unicodeRange: LATIN },
  { font: 'hand', url: caveatExt, unicodeRange: LATIN_EXT },
  { font: 'heavy', url: antonLatin, unicodeRange: LATIN },
  { font: 'heavy', url: antonExt, unicodeRange: LATIN_EXT },
];

/** Loads the fonts into the page (once; failures are logged, the text then uses a fallback font). */
export const loadFonts = (): Promise<void> =>
  loadOverlayFonts(FONT_FILES).catch((e) => console.warn('immich-video: overlay fonts failed to load', e));
