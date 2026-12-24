# Design rules

What every Pervestiga screen follows, on the website and in the Android and Windows apps. The apps'
colours and drawings are tested against the ones here.

## The work leads
- The note is the screen. What is around it sits a step darker (`--shell`) and stays quiet until it is used.
- Structure is a hairline above and below (`card`), never a box. No glow, no gradient, no pill, no shadow
  under what is part of the page.
- One main action in a place. What is done now and then is in that place's menu, always in the same spot.
- Everything that matters shows. Nothing is hidden to look tidy.

## Colour means something
- Neutral everywhere else: iron and frost, and the greys between.
- `--ok` green: it worked. `--fail` red: it failed. `--run` blue: it is running. A cell's left edge says which;
  dashed, its code changed since.
- In code: keywords are bold in the text's own colour, strings brass, numbers copper, functions and types steel.
- Three steps of text, each readable (4.5:1 or more): `--fg` for the work, `--muted` beside it, `--faint` for its details.

## The hammer
- The mark is a P that is a hammer: one bar of metal, cut and folded. It is drawn by `scripts/make-mark.py`.
- What is pressed is cut like it (`struck`): straight corners taken off, not rounded.
- The front page's picture is a real network's answer, struck in metal and worked out facet by facet
  (`src/lib/ui/relief.ts`). A picture is made from the work itself, or left out.

## Type and space
- Archivo for everything, from plain text to titles at their widest and heaviest (`mighty`). JetBrains Mono for
  code, file names and what a program printed, and nothing else.
- Every page stands on the same twelve columns and the same edges (`wrap`), with its title in the same place.
- Text runs to about 42rem and no wider.

## Words
- Short and plain. Each page says what is true today, for each app, and names what isn't there. No promises of what is coming.
- Pages are called and laid out the way people already know: Download, Pricing, Get started, System requirements,
  Privacy policy, Terms of service. Someone should never have to learn our words to find something.

## Known order, our own hand
What a page is called and the order it goes in follow the standard. How it looks never does: the wide struck titles,
the cut corners, the hairlines, one metal and one light, and steps numbered in the title's own weight (`Steps`).
Take the logo off any page and it should still be plainly ours.
