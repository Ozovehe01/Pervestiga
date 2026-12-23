// The terminal's screen (lib/run/screen.ts). The cases are also the Android app's (core ScreenTest.kt), written by
// `UPDATE_SCREEN=1 vitest run tests/screen.test.ts` and read over by a person.
import { drawn, legible, signs } from "@/lib/run/legible";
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
  { name: "a wheel to a program with the mouse, and one it copied", columns: 20, lines: 4, feed: [`${E}[?1049h${E}[?1000h${E}[?1006h${E}[2;3Hhi${E}]52;c;aMOpIOKckw==\u0007`] },
  { name: "a wheel as arrow keys", columns: 20, lines: 4, feed: [`${E}[?1049h${E}[?1hless`] },
  { name: "bash's own prompt line", columns: 20, lines: 3, feed: [`${E}[?2004h$ lx\b${E}[Ks\r\n${E}[?2004la b`] },
];

// Programs do anything, in any order: made up from every code there is, the same each time. How this screen shows
// such as these was compared with xterm.js, letter by letter, along with what some thirty programs draw.
let dice = 7;
const roll = (n: number) => (dice = (dice * 48271) % 2147483647) % n;
const pick = <T,>(all: ArrayLike<T>): T => all[roll(all.length)]!;
const num = () => pick(["", "0", "1", "2", "3", "5", "9", "40"]);
const PARTS: (() => string)[] = [
  () => pick(["a", "hello world", "0123456789abcdefghij", "漢字", "✅ok", "é", "e\u0301x", "🙂", "─│┐", "qqxx"]),
  () => pick(["\r", "\n", "\r\n", "\b", "\t", "\u000b", "\u000e", "\u000f"]),
  () => `${E}[${num()}${pick("ABCDEFGIZ`aedXPLMST@JKg")}`,
  () => `${E}[${num()};${num()}${pick("Hf")}`,
  () => `${E}[${1 + roll(5)};${3 + roll(6)}r`,
  () => `${E}[${pick(["", "1", "2", "3", "4", "4:3", "4:0", "7", "8", "9", "21", "22", "23", "24", "27", "28", "29", "31", "42", "97", "101", "38;5;200", "48;5;17", "38;2;1;2;3", "48:2::9:8:7", "38:5:77", "58;5;3;1", "39", "49", "1;31;44"])}m`,
  () => `${E}[?${pick(["6", "7", "25", "1048", "1049", "1047"])}${pick("hlh")}`,
  () => `${E}[4${pick("hll")}`,
  () => `${E}${pick(["7", "8", "D", "E", "M", "H", "(0", "(B", ")0", ")B", "#8", "[s", "[u", "[!p", "[r", "[6n"])}`,
  () => `x${E}[${num()}b`,
];
for (let n = 1; n <= 60; n++) CASES.push({ name: `made up ${n}`, columns: pick([10, 17, 24]), lines: pick([5, 8]), feed: Array.from({ length: 40 }, () => pick(PARTS)()), ...(n % 4 ? {} : { fit: [pick([7, 13, 30]), pick([4, 9])] as [number, number] }) });

const seen = CASES.map((c) => {
  const s = new Screen(c.columns, c.lines);
  c.feed.forEach((f) => s.feed(f));
  if (c.fit) s.resize(...c.fit);
  return { ...c, whole: s.whole, asked: s.asked, cursor: s.cursor, show: s.show(), caret: s.show(true), copied: s.copied, replies: s.replies, wheel: s.wheel(-2, 1, 2), click: s.click(1, 2), places: s.places, highlighted: s.highlighted, found: s.find("hello") };
});
if (process.env.UPDATE_SCREEN) writeFileSync(FILE, `[\n${seen.map((s) => JSON.stringify(s)).join(",\n")}\n]\n`);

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
    // What it is, is answered where the program runs (pv_machine.py answers()).
    expect(s.replies).toBe(`${E}[1;3R`);
    expect([s.appKeys, s.marksPaste]).toEqual([true, true]);
  });
  it("the wheel and clicks go to the program that wants them", () => {
    const s = new Screen(20, 5);
    expect([s.wheel(-2), s.click(1, 1)]).toEqual([null, null]);
    s.feed(`${E}[?1049h`);
    expect(s.wheel(-2)).toBe(`${E}[A${E}[A`);
    s.feed(`${E}[?1h`);
    expect(s.wheel(1)).toBe(`${E}OB`);
    s.feed(`${E}[?1007l`);
    expect(s.wheel(1)).toBe(null);
    s.feed(`${E}[?1000h`);
    expect(s.wheel(-1, 2, 3)).toBe(`${E}[M\u0060$#`);
    s.feed(`${E}[?1006h`);
    expect(s.wheel(1, 99, 3)).toBe(`${E}[<65;4;5M`);
    expect(s.click(0, 0)).toBe(`${E}[<0;1;1M${E}[<0;1;1m`);
    s.feed(`${E}[?1000l${E}[?1049l`);
    expect(s.wheel(1)).toBe(null);
  });
  it("text a program copies is given for the clipboard", () => {
    const s = new Screen(20, 5);
    s.feed(`${E}]52;c;aMOpIOKckw==\u0007`);
    expect(s.copied).toBe("hé ✓");
    s.copied = null;
    s.feed(`${E}]52;c;?\u0007`);
    expect(s.copied).toBe(null);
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

it("text too near its ground is brought away from it, as far as it can be read", () => {
  // The same in the Android app's ScreenTest.
  expect(signs("\u23f5\u23f5 auto \u23fa ok \u23bf")).toBe("\u25b6\u25b6 auto \u25cf ok \u2514");
  expect([legible(0x3a444a, 0xbcbcbc), legible(0x0b0d0f, 0x1757b0), legible(0xd0d0d0, 0xe3e9ec), legible(0x808080, 0x808080), legible(0xffffff, 0x005f87)].map((c) => c.toString(16))).toEqual(["3a444a", "e6e6e7", "686868", "808080", "ffffff"]);
  expect([drawn("─ █ "), drawn("⠋"), drawn("a─")]).toEqual([true, true, false]);
});
