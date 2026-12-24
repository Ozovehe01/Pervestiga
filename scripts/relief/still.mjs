#!/usr/bin/env node
// Writes the front page's picture as still files, from the finished network in public/relief.bin:
//   public/relief.svg (for a browser without scripts), src/app/opengraph-image.png (what a link to the site shows).
// Run after train.py:  npm run relief
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { BRAND, NAME } from "../../src/lib/ui/brand.ts";
import { colour, facets, readRun } from "../../src/lib/ui/relief.ts";

const root = new URL("../../", import.meta.url).pathname;

/** The pieces of the last step as SVG paths, one per colour: a coil of radius `r` around (x, y) in a w by h picture. */
export function drawing(net, metal, { w, h, x, y, r }) {
  const f = facets(net, { left: -x / r - 0.05, top: -y / r - 0.05, right: (w - x) / r + 0.05, bottom: (h - y) / r + 0.05 });
  const byColour = new Map();
  for (let i = 0; i < f.count; i++) {
    let d = "";
    for (let k = f.start[i]; k < f.start[i + 1]; k += 2) d += `${d ? "L" : "M"}${(x + r * f.xy[k]).toFixed(1)} ${(y + r * f.xy[k + 1]).toFixed(1)}`;
    const c = colour(metal, f.gx[i], f.gy[i]);
    byColour.set(c, (byColour.get(c) ?? "") + d + "Z");
  }
  return [...byColour].map(([c, d]) => `<path fill="${c}" stroke="${c}" d="${d}"/>`).join("");
}

const svg = (w, h, inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" stroke-width=".6" stroke-linejoin="round">${inner}</svg>`;

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = await readFile(root + "public/relief.bin");
  const net = readRun(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)).at(-1).net;
  await writeFile(root + "public/relief.svg", svg(720, 720, drawing(net, "iron", { w: 720, h: 720, x: 360, y: 360, r: 270 })) + "\n");
  const tall = 58; // the name's capitals
  const name = `<svg x="72" y="${315 - tall - 76}" width="${(tall * NAME.width) / 100}" height="${(tall * NAME.height) / 100}" viewBox="0 0 ${NAME.width} ${NAME.height}"><path d="${NAME.path}" fill="${BRAND.frost}"/></svg>`;
  const preview = svg(1200, 630, `<rect width="1200" height="630" fill="${BRAND.iron}"/>${drawing(net, "iron", { w: 1200, h: 630, x: 880, y: 315, r: 236 })}${name}`);
  await sharp(Buffer.from(preview)).png({ compressionLevel: 9 }).toFile(root + "src/app/opengraph-image.png");
  console.log("relief stills written");
}
