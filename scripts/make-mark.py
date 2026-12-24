#!/usr/bin/env python3
"""Draws the Pervestiga mark and name (the MARK and NAME paths in src/lib/ui/brand.ts).

The P is a hammer: a slab of a head with its corners cut, over a short handle. One bar makes it: up the
handle, over the top, and once round, stopping short of where it began. The front page's picture does the
same. Its grid is 40 units to the capitals' height and its straight edges are on even units, so in a 32 or
64 px icon every one of them is on a whole pixel. Its strokes are as heavy as the letters beside it: the
rest of the name is Archivo (SIL Open Font License) at its widest, so the name and the app's titles are
one voice. Prints JSON; paste it into brand.ts, then `npm run icons`.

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
CAPITALS = 688  # font units (1000 to the em)


def poly(*points):
    path = pathops.Path()
    pen = path.getPen()
    pen.moveTo(points[0])
    for p in points[1:]:
        pen.lineTo(p)
    pen.closePath()
    return path


def hammer():
    """The P on its grid (capitals 40 tall, y down), a unit being a 40th of the font's capitals."""
    head = poly((5, 0), (40, 0), (48, 8), (48, 18), (40, 26), (5, 26), (0, 21), (0, 5))
    handle = poly((8, 20), (20, 20), (20, 40), (8, 40))
    gap = poly((20, 27), (20, 10), (33, 10), (36, 13), (36, 16), (26, 16), (26, 27))
    p = pathops.op(pathops.op(head, handle, ADD), gap, CUT)
    out, u = pathops.Path(), CAPITALS / 40
    p.draw(TransformPen(out.getPen(), (u, 0, 0, u, 0, -CAPITALS)))
    return out


def main(font_file):
    font = instantiateVariableFont(TTFont(font_file), {"wght": 840, "wdth": 125})
    glyphs, names = font.getGlyphSet(), font.getBestCmap()

    def svg(path, scale, dx, dy):
        pen = SVGPathPen(None, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
        path.draw(TransformPen(pen, (scale, 0, 0, scale, dx, dy)))
        return pen.getCommands()

    p = hammer()
    left, top, right, bottom = p.bounds
    name, x, track = p, right + 30, -30
    for letter in "ervestiga":
        glyph = glyphs[names[ord(letter)]]
        shape = pathops.Path()
        glyph.draw(TransformPen(shape.getPen(glyphSet=glyphs), (1, 0, 0, -1, x, 0)))
        name = pathops.op(name, shape, ADD)
        x += glyph.width + track
    k = 48 / (right - left)
    n_left, n_top, n_right, n_bottom = name.bounds
    s = 100 / CAPITALS  # the capitals are 100 tall
    print(json.dumps({
        "mark": svg(p, k, 32 - k * (left + right) / 2, 32 - k * (top + bottom) / 2),
        "name": {
            "width": round((n_right - n_left) * s, 2),
            "height": round((n_bottom - n_top) * s, 2),
            "path": svg(name, s, -n_left * s, -n_top * s),
        },
    }))


main(sys.argv[1])
