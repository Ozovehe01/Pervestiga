#!/usr/bin/env python3
"""Draws the Pervestiga mark and name (the MARK and NAME paths in src/lib/ui/brand.ts).

The P is a hammer: its head is the bowl, its short bound grip the stem, and the strike through the
head is the letter's opening. The rest of the name is Archivo (SIL Open Font License) at its widest,
so the name and the app's titles are one voice. Prints JSON; paste it into brand.ts, then
`npm run icons`.

    pip install fonttools skia-pathops
    python scripts/make-mark.py Archivo[wdth,wght].ttf
"""
import json
import sys

import pathops
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

CUT, ADD = pathops.PathOp.DIFFERENCE, pathops.PathOp.UNION


def poly(*points):
    path = pathops.Path()
    pen = path.getPen()
    pen.moveTo(points[0])
    for p in points[1:]:
        pen.lineTo(p)
    pen.closePath()
    return path


def strike(points, widths):
    """A cut through the points, as wide across at each as `widths` says."""
    left = [(x - w / 2, y) for (x, y), w in zip(points, widths)]
    right = [(x + w / 2, y) for (x, y), w in zip(points, widths)]
    return poly(*left, *reversed(right))


def hammer():
    """The P, in font units (1000 to the em, y down): its head as tall as the font's capitals start, its grip down to where the g ends."""
    top, foot = -688, 236
    head = poly((30, top + 70), (100, top), (800, top), (890, top + 90), (890, -350), (800, -260), (100, -260), (30, -330))
    grip = poly((184, -300), (364, -300), (364, foot - 74), (404, foot - 34), (404, foot), (144, foot), (144, foot - 34), (184, foot - 74))
    p = pathops.op(head, grip, ADD)
    p = pathops.op(p, strike([(656, -750), (502, -512), (634, -490), (456, -230)], [132, 108, 104, 72]), CUT)
    for y in (-110, -20, 70):  # the grip's binding
        p = pathops.op(p, poly((140, y), (410, y - 44), (410, y - 14), (140, y + 30)), CUT)
    return p


def main(font_file):
    font = instantiateVariableFont(TTFont(font_file), {"wght": 840, "wdth": 125})
    glyphs, names = font.getGlyphSet(), font.getBestCmap()

    def svg(path, scale, dx, dy):
        pen = SVGPathPen(None, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
        path.draw(TransformPen(pen, (scale, 0, 0, scale, dx, dy)))
        return pen.getCommands()

    p = hammer()
    left, top, right, bottom = p.bounds
    name, x, track = p, 925 - 30, -30
    for letter in "ervestiga":
        glyph = glyphs[names[ord(letter)]]
        shape = pathops.Path()
        glyph.draw(TransformPen(shape.getPen(glyphSet=glyphs), (1, 0, 0, -1, x, 0)))
        name = pathops.op(name, shape, ADD)
        x += glyph.width + track
    k = 46 / (bottom - top)
    n_left, n_top, n_right, n_bottom = name.bounds
    s = 100 / 688  # the capitals are 100 tall
    print(json.dumps({
        "mark": svg(p, k, 32 - k * (left + right) / 2, 32 - k * (top + bottom) / 2),
        "name": {
            "width": round((n_right - n_left) * s, 2),
            "height": round((n_bottom - n_top) * s, 2),
            "path": svg(name, s, -n_left * s, -n_top * s),
        },
    }))


main(sys.argv[1])
