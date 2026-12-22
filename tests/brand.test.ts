import { describe, expect, it } from "vitest";
import { BRAND, MARK, logoSvg } from "@/lib/ui/brand";

describe("logoSvg", () => {
  it("draws the mark in frost on an iron square, nothing else", () => {
    const svg = logoSvg();
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain(`rx="${MARK.radius}" fill="${BRAND.iron}"`);
    expect(svg).toContain(`<path d="${MARK.path}" fill="${BRAND.frost}"/>`);
    const colours = new Set(svg.match(/#[0-9a-f]{6}/gi));
    expect(colours).toEqual(new Set([BRAND.iron, BRAND.frost])); // monochrome
  });

  it("uses a full-bleed square and shrinks the mark for maskable icons", () => {
    const svg = logoSvg({ padding: 0.12 });
    expect(svg).not.toContain("rx=");
    expect(svg).toContain("scale(0.76)");
  });

  it("rejects padding outside [0, 0.5)", () => {
    expect(() => logoSvg({ padding: 0.5 })).toThrow(RangeError);
    expect(() => logoSvg({ padding: -0.1 })).toThrow(RangeError);
  });
});
