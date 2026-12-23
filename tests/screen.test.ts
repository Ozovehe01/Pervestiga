// The terminal's screen (lib/run/screen.ts). The cases are also the Android app's (core ScreenTest.kt), written by
// `UPDATE_SCREEN=1 vitest run tests/screen.test.ts` and read over by a person.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Screen, screenOf } from "@/lib/run/screen";

const E = "\u001b";
const FILE = "tests/fixtures/screen.json";
const CASES: { name: string; columns: number; lines: number; feed: string[]; /** Then made this wide and tall. */ fit?: [number, number] }[] = [
  { name: "colours", columns: 40, lines: 5, feed: [`${E}[1;32mok${E}[0m plain ${E}[38;5;208morange${E}[39m ${E}[48;2;1;2;3mexact${E}[m\r\n${E}[2;3;4mx${E}[22;23;24my`] },
  { name: "a progress bar", columns: 40, lines: 5, feed: ["Loading 10%\rLoading 100%\r\ndone", `\r\n${E}[Ka\rb`] },
  { name: "two bars, redrawn upwards", columns: 30, lines: 6, feed: [`a 0%\r\nb 0%\r\n`, `${E}[2A${E}[Ka 50%\r\n${E}[Kb 20%\r\n`, `${E}[2A${E}[Ka 100%\r\n${E}[Kb 100%\r\n`] },
  { name: "a long line is one line", columns: 10, lines: 4, feed: ["abcdefghijklmnopqrstuvwxy\r\nnext"] },
  { name: "exactly as wide", columns: 5, lines: 4, feed: ["abcde\r\nfghij\r\nk"] },
  { name: "history", columns: 20, lines: 3, feed: ["1\r\n2\r\n3\r\n4\r\n5"] },
  { name: "codes cut in two", columns: 20, lines: 3, feed: ["a" + E, "[3", "1mred", `${E}]0;title`, `\u0007${E}[0m\ud83d`, "\ude00."] },
  { name: "a whole-screen program, still on", columns: 12, lines: 4, feed: [`$ vim\r\n${E}[?1049h${E}[H${E}[2Jhello${E}[4;1H${E}[7m-- INSERT --${E}[0m${E}[1;3H`] },
  { name: "a whole-screen program, left", columns: 12, lines: 4, feed: [`before\r\n${E}[?1049h${E}[Hinside`, `${E}[?1049lafter`] },
  { name: "scroll region, insert and delete", columns: 10, lines: 5, feed: [`a\r\nb\r\nc\r\nd\r\ne${E}[2;4r${E}[4;1H\nX${E}[r${E}[1;1H${E}[Lnew${E}[3;1H${E}[Mz${E}[5;1H12345${E}[1;2H${E}[2P${E}[@`] },
  { name: "erasing", columns: 8, lines: 4, feed: [`aaaaaaaa\r\nbbbbbbbb\r\ncccccccc${E}[2;4H${E}[1K${E}[1;4H${E}[K${E}[3;2H${E}[3X${E}[3;7H${E}[J`] },
  { name: "coloured blank", columns: 6, lines: 2, feed: [`${E}[44m${E}[2K${E}[0m`] },
  { name: "borders, wide letters, accents", columns: 8, lines: 4, feed: [`${E}(0lqk${E}(B日本e\u0301`, "語x"] },
  { name: "tabs and backspace", columns: 24, lines: 2, feed: ["a\tb\tc\b\bX"] },
  { name: "moves", columns: 10, lines: 4, feed: [`${E}[3;5Hx${E}[A${E}[2Dy${E}[Bz${E}[Gq${E}[4dw${E}[99Cr${E}7${E}[H1${E}82`] },
  { name: "made narrower", columns: 12, lines: 4, feed: ["one two three four\r\nab"], fit: [5, 3] },
  { name: "made wider", columns: 5, lines: 3, feed: ["0\r\nabcdefghijklm\r\n"], fit: [20, 6] },
  { name: "made smaller, in a whole-screen program", columns: 10, lines: 4, feed: [`shell line\r\n$ vim${E}[?1049h${E}[Hhello you${E}[4;8Hend`], fit: [6, 3] },
  { name: "links: named, broken by the program, and plain", columns: 24, lines: 9, feed: [`${E}]8;id=1;https://a.co/flow/tf-123${E}\\${E}[4;94mhttps://a.co/fl${E}[0m${E}]8;;${E}\\ x\r\nhttps://example.com/abcd\r\nefgh?i=${E}[1mj${E}[0mk.\r\nsee (http://b.co/x), and\r\nhttps://example.com/1234\r\nis next${E}]777;open;https://c.co/${E}`, "\\"] },
  { name: "bash's own prompt line", columns: 20, lines: 3, feed: [`${E}[?2004h$ lx\b${E}[Ks\r\n${E}[?2004la b`] },
];

const seen = CASES.map((c) => {
  const s = new Screen(c.columns, c.lines);
  c.feed.forEach((f) => s.feed(f));
  if (c.fit) s.resize(...c.fit);
  return { ...c, whole: s.whole, asked: s.asked, cursor: s.cursor, show: s.show(), caret: s.show(true) };
});
if (process.env.UPDATE_SCREEN) writeFileSync(FILE, `${JSON.stringify(seen, null, 1)}\n`);

describe("the terminal's screen", () => {
  it("every case shows as it was read over", () => {
    expect(existsSync(FILE)).toBe(true);
    const kept = JSON.parse(readFileSync(FILE, "utf8")) as typeof seen;
    seen.forEach((s, i) => expect(JSON.parse(JSON.stringify(s)), s.name).toEqual(kept[i]));
  });
  it("the same however the output is cut", () => {
    for (const c of CASES.filter((x) => !x.fit)) {
      const whole = new Screen(c.columns, c.lines);
      whole.feed(c.feed.join(""));
      const bits = new Screen(c.columns, c.lines);
      for (const u of c.feed.join("")) bits.feed(u);
      expect(bits.show(), c.name).toEqual(whole.show());
    }
  });
  it("a drawing is shown whole, never half", () => {
    const s = new Screen(20, 4);
    s.feed("\u001b[?2026hone\u001b[?2026l");
    s.feed("\u001b[?2026h\u001b[2J\u001b[Htw");
    expect(s.text()).toBe("one");
    s.feed("o\u001b[?20");
    expect(s.text()).toBe("one");
    s.feed("26l");
    expect(s.text()).toBe("two");
    // One that never ends isn't waited for long, nor one that asks something, nor past the program's end.
    s.feed("\u001b[?2026h\u001b[2J\u001b[Hx");
    for (let n = 0; n < 3; n++) s.feed("");
    expect(s.text()).toBe("x");
    s.feed("\u001b[?2026h\u001b[6n");
    expect(s.replies).toBe("\u001b[1;2R");
    s.feed("\u001b[?2026l\u001b[?2026hy", true);
    expect(s.text()).toBe("xy");
    expect(s.places).toEqual({ caret: 0, last: 0 });
  });
  it("answers what programs ask of a terminal", () => {
    const s = new Screen(20, 5);
    s.feed(`ab${E}[6n${E}[c${E}[?1h${E}[?2004h`);
    expect(s.replies).toBe(`${E}[1;3R${E}[?1;2c`);
    expect([s.appKeys, s.marksPaste]).toEqual([true, true]);
  });
  it("output without a terminal", () => {
    expect(screenOf("a\nbb\n10%\r100%\n").text()).toBe("a\nbb\n100%");
    expect(screenOf("x".repeat(900)).text()).toBe("x".repeat(900));
  });
  it("a lot of output stays quick and bounded", () => {
    const t = Date.now();
    const s = new Screen(100, 30);
    for (let i = 0; i < 40_000; i++) s.feed(`${E}[3${i % 8}mline ${i} of a long build${E}[0m\r\n`);
    expect(s.show().length).toBeLessThan(3_100);
    expect(Date.now() - t).toBeLessThan(5_000);
  });
});
