// The Pervestiga mark: a P whose stem walks off in two square footsteps (vestigia,
// the traces an inquiry follows) and whose closed bowl holds a dot (the finding).
// Monochrome: ash on charcoal.
// One definition, used by the <LogoMark> component and by
// scripts/make-icons.mjs (favicon, PWA and apple icons).
// Pure data and string building only, so the Node icon script can import it.

/** The two brand colours. They are also the dark theme's --bg and --fg (set on <html> in layout.tsx). */
export const BRAND = {
  charcoal: "#161616",
  ash: "#e8e6e3",
} as const;

/** 64-unit grid. `paths` are stroked; `fills` are solid shapes. */
export const MARK = {
  viewBox: 64,
  radius: 14, // icon background corner
  stroke: 4,
  paths: [
    "M21 34V14H34A10 10 0 0 1 34 34Z", // the P: stem and closed bowl
  ],
  fills: [
    "M19 40H23V44H19Z", // first footstep
    "M19 48H23V52H19Z", // second footstep
    "M29 24A3.5 3.5 0 1 0 36 24A3.5 3.5 0 1 0 29 24Z", // the finding
  ],
} as const;

/**
 * Standalone SVG of the mark: ash glyphs on a charcoal square. `padding` (0..0.5
 * of the size) makes the background full-bleed and shrinks the glyphs inside it,
 * for maskable icons that crop to a circle; at 0 the background has rounded corners.
 */
export function logoSvg({ padding = 0 }: { padding?: number } = {}): string {
  if (padding < 0 || padding >= 0.5) throw new RangeError("padding must be in [0, 0.5)");
  const v = MARK.viewBox;
  const offset = v * padding;
  const scale = 1 - 2 * padding;
  const rx = padding > 0 ? "" : ` rx="${MARK.radius}"`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${v} ${v}">` +
    `<rect width="${v}" height="${v}"${rx} fill="${BRAND.charcoal}"/>` +
    `<g transform="translate(${offset} ${offset}) scale(${scale})">` +
    MARK.paths.map((d) => `<path d="${d}" fill="none" stroke="${BRAND.ash}" stroke-width="${MARK.stroke}" stroke-linecap="square" stroke-linejoin="miter"/>`).join("") +
    MARK.fills.map((d) => `<path d="${d}" fill="${BRAND.ash}"/>`).join("") +
    `</g></svg>`
  );
}
