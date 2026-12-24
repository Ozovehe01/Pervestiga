import { describe, expect, it } from "vitest";
import { BRAND, MARK, logoSvg } from "@/lib/ui/brand";

describe("logoSvg", () => {
  it("draws the mark in frost on an iron square, nothing else", () => {
    const svg = logoSvg();
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain(`<path d="M${MARK.cut} 0H${64 - MARK.cut}L64 ${MARK.cut}V${64 - MARK.cut}L${64 - MARK.cut} 64H${MARK.cut}L0 ${64 - MARK.cut}V${MARK.cut}Z" fill="${BRAND.iron}"/>`);
    expect(svg).toContain(`<path d="${MARK.path}" fill="${BRAND.frost}"/>`);
    const colours = new Set(svg.match(/#[0-9a-f]{6}/gi));
    expect(colours).toEqual(new Set([BRAND.iron, BRAND.frost])); // monochrome
  });

  it("is a P with one opening, its straight edges on whole pixels at 32 px", () => {
    expect(MARK.path.match(/[MZ]/g)).toEqual(["M", "Z"]); // one piece
    const straight = [...MARK.path.matchAll(/[HV](\d+)/g)].map((m) => Number(m[1])).filter((n) => ![13, 41, 25, 17].includes(n)); // the rest end at a cut corner
    expect(straight.every((n) => n % 2 === 0)).toBe(true);
  });

  it("uses a whole square and shrinks the mark for icons a phone crops itself", () => {
    const svg = logoSvg({ padding: 0.12 });
    expect(svg).toContain(`<path d="M0 0H64V64H0Z" fill="${BRAND.iron}"/>`);
    expect(svg).toContain("scale(0.76)");
  });

  it("rejects padding outside [0, 0.5)", () => {
    expect(() => logoSvg({ padding: 0.5 })).toThrow(RangeError);
    expect(() => logoSvg({ padding: -0.1 })).toThrow(RangeError);
  });
});
