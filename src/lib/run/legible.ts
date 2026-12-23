// Text a program coloured for another ground (black on a bar that is not white here, pale grey on a light theme)
// is brought away from the ground it is on, only as far as it can be read. Colours are 0xRRGGBB. The Android app
// has the same (core Legible.kt).

const LEAST = 4.5;
const light = (c: number) => {
  const part = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * part(c >> 16) + 0.7152 * part((c >> 8) & 255) + 0.0722 * part(c & 255);
};
const apart = (a: number, b: number) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
const mixed = (a: number, b: number, tenths: number) => [16, 8, 0].reduce((c, at) => c | (Math.floor((((a >> at) & 255) * (10 - tenths) + ((b >> at) & 255) * tenths) / 10) << at), 0);

/** The colour to write in; the same one when it reads already, or when it is the ground's own, which is meant not to show. */
export function legible(ink: number, ground: number): number {
  if (ink === ground || apart(ink, ground) >= LEAST) return ink;
  const away = apart(0xffffff, ground) >= apart(0, ground) ? 0xffffff : 0;
  for (let t = 1; t < 10; t++) {
    const c = mixed(ink, away, t);
    if (apart(c, ground) >= LEAST) return c;
  }
  return away;
}

/** Signs that hardly any phone's fonts have, or only as pictures (play, record, a corner), as the nearest the terminal's own font has. */
const SIGNS: Record<string, string> = { "\u23f4": "\u25c0", "\u23f5": "\u25b6", "\u23f6": "\u25b2", "\u23f7": "\u25bc", "\u23f8": "\u2016", "\u23f9": "\u25a0", "\u23fa": "\u25cf", "\u23bf": "\u2514" };
export const signs = (text: string) => text.replace(/[\u23f4-\u23fa\u23bf]/g, (c) => SIGNS[c]!);

/** Lines, blocks and arrows a program draws with: their colour is the picture's, not text to be read. */
export const drawn = (text: string) => /^[\s\u2500-\u259f\u2800-\u28ff\ue0a0-\ue0d7]*$/.test(text);
