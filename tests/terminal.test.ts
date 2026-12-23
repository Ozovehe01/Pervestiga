// The note's terminal (lib/run/terminal.ts) over a machine that is only told here.
import { describe, expect, it, vi } from "vitest";
import type { Machine, ShellOutput } from "@/lib/ai/machine";
import { awaitsHandBack, completed, going, isHandBack, keyBytes, placeName, Terminal } from "@/lib/run/terminal";

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** Commands end when told to; what was asked is kept. */
function fake() {
  const asked: string[] = [];
  const polls = new Map<string, (r: Partial<ShellOutput>) => void>();
  let n = 0;
  const out = (job: string, r: Partial<ShellOutput>): ShellOutput => ({ job, text: "", at: 0, done: null, cwd: "/lab/work/n", running: [], ...r });
  const machine = {
    cellRan: () => {},
    ask: async (a: { op: string; job?: string; command?: string; text?: string }) => {
      asked.push([a.op, a.job, a.command ?? a.text].filter(Boolean).join(" "));
      if (a.op === "run") return a.command!.startsWith("quick") ? out(String(++n), { text: "ok\r\n", done: { exit: 0, why: "", seconds: 0.1 } }) : out(String(++n), { text: "name? " });
      if (a.op === "poll") return new Promise((r) => polls.set(a.job!, (x) => r(out(a.job!, x))));
      if (a.op === "jobs") return { jobs: [{ job: "90", command: "ls", text: "a  b\n", cut: false, done: { exit: 0, why: "", seconds: 1 } }, { job: "91", command: "top", text: "", cut: false, done: null, columns: 80, lines: 24, size: 4 }], cwd: "/lab/work/n/repo" };
      return {};
    },
  } as unknown as Machine;
  return { machine, asked, say: (job: string, r: Partial<ShellOutput>) => polls.get(job)!(r) };
}
const end = (exit: number) => ({ exit, why: "", seconds: 1 });

describe("the note's terminal", () => {
  it("runs one command after another, and types to the one that asks", async () => {
    const f = fake();
    const t = new Terminal(f.machine, { columns: 60, lines: 20 });
    const a = t.run("ask");
    const b = t.run("quick");
    await wait(5);
    expect([t.live === a, b.job, a.screen.text().trim()]).toEqual([true, null, "name?"]);
    t.type("Ad");
    t.type("a\r");
    t.type("!");
    await wait(5);
    expect(f.asked.filter((x) => x.startsWith("type"))).toEqual(["type 1 Ad", "type 1 a\r!"]);
    f.say("1", { text: "Ada\r\nhi\r\n", done: end(0), cwd: "/tmp" });
    await wait(5);
    expect([t.live, t.cwd, a.screen.text(), b.done?.exit]).toEqual([null, "/lab/work/n", "name? Ada\nhi", 0]);
  });
  it("one left running goes on while the next runs, and can be returned to", async () => {
    const f = fake();
    const t = new Terminal(f.machine);
    const a = t.run("serve");
    await wait(5);
    t.leave();
    const b = t.run("quick");
    await wait(5);
    expect([b.done?.exit, going(a), t.live]).toEqual([0, true, null]);
    t.returnTo(a);
    expect(t.live).toBe(a);
  });
  it("shows what ran before, and follows what is still going", async () => {
    const f = fake();
    const t = new Terminal(f.machine);
    await t.look();
    await t.look();
    expect(t.blocks.map((b) => [b.command, b.open])).toEqual([["ls", false], ["top", true]]);
    expect([t.live?.command, placeName(t.cwd), t.history()]).toEqual(["top", "~/repo", ["top"]]);
    f.say("91", { text: "bye", done: end(1) });
    await wait(5);
    expect(t.blocks[1]!.done?.exit).toBe(1);
  });
  it("answers what a program asks of its terminal, and tells it a new size once", async () => {
    vi.useFakeTimers();
    const f = fake();
    const t = new Terminal(f.machine);
    const a = t.run("vim");
    await vi.advanceTimersByTimeAsync(5);
    f.say("1", { text: "\u001b[6n" });
    await vi.advanceTimersByTimeAsync(5);
    expect(f.asked).toContain("type 1 \u001b[1;7R");
    t.resize(50, 10);
    t.resize(40, 12);
    await vi.advanceTimersByTimeAsync(400);
    expect(f.asked.filter((x) => x.includes("[8;"))).toEqual(["type 1 \u001b[8;12;40t"]);
    expect(a.screen.columns).toBe(40);
    vi.useRealTimers();
  });
  it("one that hasn't started can be taken back", async () => {
    const f = fake();
    const t = new Terminal(f.machine);
    const a = t.run("ask");
    const b = t.run("rm -rf x");
    await wait(5);
    await t.stop(b);
    f.say("1", { done: end(0) });
    await wait(5);
    expect([going(a), going(b), f.asked.some((x) => x.includes("rm"))]).toEqual([false, false, false]);
  });
  it("a sign-in that ended on the machine's own address is passed on to it", async () => {
    expect(["http://localhost:8976/oauth/callback?code=a&state=b", " http://127.0.0.1:5000/?code=x\n", "http://localhost:3000/", "https://example.com/?code=1", "curl http://localhost:1/?a"].map(isHandBack)).toEqual([true, true, false, false, false]);
    const f = fake();
    const t = new Terminal(f.machine);
    t.run("wrangler login");
    await wait(5);
    expect(awaitsHandBack(t.live)).toBe(false);
    f.say("1", { text: "Open https://x.com/oauth?redirect_uri=http%3A%2F%2Flocalhost%3A8976%2Fcb\r\n" });
    await wait(5);
    expect(awaitsHandBack(t.live)).toBe(true);
    await t.handBack("http://localhost:8976/cb?code=it's");
    expect(f.asked.at(-1)).toBe("run curl -sS -o /dev/null -- 'http://localhost:8976/cb?code=it%27s'");
  });
  it("Tab fills in what can only follow", () => {
    expect(completed("cat da", "da", ["data.csv", "data.json"])).toEqual({ line: "cat data.", options: ["data.csv", "data.json"] });
    expect(completed("cat x", "x", ["x\\ y.txt"])).toEqual({ line: "cat x\\ y.txt ", options: [] });
    expect(completed("cd s", "s", ["src/"])).toEqual({ line: "cd src/", options: [] });
    expect(completed("cd s", "s", [])).toEqual({ line: "cd s", options: [] });
  });
  it("keys as a terminal sends them", () => {
    expect([keyBytes({ key: "ArrowUp" }), keyBytes({ key: "ArrowUp" }, true), keyBytes({ key: "c", ctrlKey: true }), keyBytes({ key: "ArrowLeft", ctrlKey: true }), keyBytes({ key: "Tab", shiftKey: true }), keyBytes({ key: "a" }), keyBytes({ key: "v", metaKey: true }), keyBytes({ key: "b", altKey: true })]).toEqual(["\u001b[A", "\u001bOA", "\u0003", "\u001b[1;5D", "\u001b[Z", null, null, "\u001bb"]);
  });
});
