// The note's terminal (lib/run/terminal.ts) over a machine that is only told here.
import { describe, expect, it, vi } from "vitest";
import { type Machine, type ShellOutput, Unreached } from "@/lib/ai/machine";
import { completed, edited, going, HELD, retyped, isHandBack, keyBytes, placeName, signInOf, tabName, Terminal, Terminals } from "@/lib/run/terminal";

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** Commands end when told to; what was asked is kept. */
function fake() {
  const asked: string[] = [];
  const polls = new Map<string, (r: Partial<ShellOutput>) => void>();
  let n = 0;
  let passed: Partial<ShellOutput> = {};
  const out = (job: string, r: Partial<ShellOutput>): ShellOutput => ({ job, text: "", at: 0, done: null, cwd: "/lab/work/n", running: [], ...r });
  const machine = {
    cellRan: () => {},
    ask: async (a: { op: string; job?: string; command?: string; text?: string }) => {
      asked.push([a.op, a.job, a.command ?? a.text].filter(Boolean).join(" "));
      if (a.op === "run" && a.command!.startsWith("curl")) return out(String(++n), passed);
      if (a.op === "run") return a.command!.startsWith("quick") ? out(String(++n), { text: "ok\r\n", done: { exit: 0, why: "", seconds: 0.1 } }) : out(String(++n), { text: "name? " });
      if (a.op === "poll") return new Promise((r) => polls.set(a.job!, (x) => r(out(a.job!, x))));
      if (a.op === "jobs") return { jobs: [{ job: "90", command: "ls", text: "a  b\n", cut: false, done: { exit: 0, why: "", seconds: 1 } }, { job: "91", command: "top", text: "", cut: false, done: null, columns: 80, lines: 24, size: 4 }], cwd: "/lab/work/n/repo" };
      return {};
    },
  } as unknown as Machine;
  return { machine, asked, say: (job: string, r: Partial<ShellOutput>) => polls.get(job)!(r), passes: (r: Partial<ShellOutput>) => void (passed = r) };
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
  it("each tab is a shell of its own: opened, switched to and closed", async () => {
    const asked: unknown[] = [];
    let jobs: unknown[] = [];
    let others: unknown[] = [];
    const machine = {
      cellRan: () => {},
      ask: async (a: { op: string; tab?: number; command?: string }) => {
        if (a.op === "jobs") return { jobs, cwd: "/lab/work/n", tabs: others };
        if (a.op === "poll") return new Promise(() => {});
        asked.push([a.op, a.tab, a.command].filter(Boolean).join(" "));
        return { job: "7", text: "", at: 0, done: a.command === "serve" ? null : end(0), cwd: `/lab/work/n/${a.command?.split(" ")[1]}`, running: [] };
      },
    } as unknown as Machine;
    const all = new Terminals(machine);
    await all.look();
    all.on.run("serve");
    await wait(5);
    all.open();
    all.on.run("cd repo");
    await wait(5);
    expect([all.all.map(tabName), all.on.tab, asked]).toEqual([["serve", "repo"], 2, ["run 1 serve", "run 2 cd repo"]]);
    all.on.clear();
    expect([all.on.blocks, all.on.history(), tabName(all.on)]).toEqual([[], ["cd repo"], "repo"]);
    all.show(all.all[0]!);
    await all.close(all.on);
    expect([all.all.length, all.on.tab, asked.at(-1)]).toEqual([1, 2, "clear 1"]);
    await all.close(all.on);
    expect(all.all.length).toBe(1);
    // Opened again: where the last command was, without a first one that has nothing in it.
    jobs = [{ job: "7", command: "cd repo", text: "", cut: false, done: end(0), columns: 80, lines: 24, tab: 2 }];
    others = [{ tab: 2, cwd: "/lab/work/n/repo" }, { tab: 3, cwd: "/lab/work/n" }];
    const again = new Terminals(machine);
    await again.look();
    expect([again.all.map((t) => [t.tab, tabName(t), t.blocks.length]), again.on.tab]).toEqual([[[2, "repo", 1], [3, "~", 0]], 2]);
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
  it("a whole-screen program comes back as it was, and draws again once", async () => {
    vi.useFakeTimers();
    const asked: string[] = [];
    const machine = {
      ask: async (a: { op: string; text?: string }) => {
        if (a.op === "jobs") return { jobs: [{ job: "5", command: "codex", text: "\u001b[?1049hhalf", cut: true, done: null, columns: 57, lines: 20, size: 90_000 }], cwd: "/lab/work/n" };
        if (a.op === "poll") return new Promise(() => {});
        return void asked.push(a.text!);
      },
    } as unknown as Machine;
    const all = new Terminals(machine);
    await all.look();
    expect([all.on.live?.screen.whole, asked]).toEqual([true, []]);
    all.resize(48, 30);
    await vi.advanceTimersByTimeAsync(700);
    all.resize(48, 30);
    await vi.advanceTimersByTimeAsync(700);
    expect([asked, all.on.live?.screen.columns]).toEqual([["\u001b[8;29;48t", "\u001b[8;30;48t"], 48]);
    vi.useRealTimers();
  });
  it("what a phone's keyboard corrects is corrected in the program", () => {
    const said = (was: string, now: string) => Object.values(retyped(HELD + was, now)).join("|");
    expect(said("", `${HELD}i`)).toBe("|i");
    expect(said("ik", `${HELD}I'm `)).toBe("\u007f\u007f|I'm ");
    expect(said("the terinal", `${HELD}the terminal `)).toBe("\u007f".repeat(4) + "|minal ");
    expect(said("ab", `${HELD}a`)).toBe("\u007f|");
    expect(said("", "")).toBe("\u007f|");
    expect(said("a😀", `${HELD}a\n`)).toBe("\u007f|\r");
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
    expect(signInOf(t.live)).toBe(null);
    f.say("1", { text: "Open https://x.com/oauth?redirect_uri=http%3A%2F%2Flocalhost%3A8976%2Fcb\r\n" });
    await wait(5);
    expect(signInOf(t.live)).toEqual({ page: "https://x.com/oauth?redirect_uri=http%3A%2F%2Flocalhost%3A8976%2Fcb", port: 8976 });
    const back = "http://localhost:8976/cb?code=it's";
    const ended = (exit: number, text: string) => (f.passes({ text, done: end(exit) }), t.handBack(back));
    expect(await ended(7, "000")).toBe("The program is no longer waiting for this sign-in. Run it again.");
    expect(await ended(0, "400")).toBe("The program didn’t accept this address. Start the sign-in again.");
    expect(signInOf(t.live)?.port).toBe(8976);
    expect(await ended(0, "200")).toBe(null);
    // To its last page: some programs wait for that one.
    expect(f.asked.at(-1)).toBe("run curl -sSL --max-redirs 5 -m 25 -o /dev/null -w '%{http_code}' -- 'http://localhost:8976/cb?code=it%27s'");
    expect(signInOf(t.live)).toBe(null);
  });
  it("a sign-in the program opened by itself is finished here too, though its screen shows another way in", async () => {
    const f = fake();
    const t = new Terminal(f.machine, { columns: 80, lines: 20 });
    t.run("agent");
    await wait(5);
    const page = "https://x.com/oauth?code=true&redirect_uri=http%3A%2F%2Flocalhost%3A41234%2Fcallback";
    f.say("1", { text: `\u001b]777;open;${page}\u0007Opening your browser…\r\n` });
    await wait(5);
    t.opened(t.live!);
    expect(signInOf(t.live)).toEqual({ page, port: 41234 });
    f.say("1", { text: "It didn't open? https://x.com/oauth?code=true&redirect_uri=https%3A%2F%2Fx.com%2Fcode\r\nPaste code here: " });
    await wait(5);
    expect(signInOf(t.live)?.port).toBe(41234);
    // Signed in: the program puts another screen in its place.
    f.say("1", { text: "\u001b[2J\u001b[3J\u001b[HWelcome\r\n" });
    await wait(5);
    expect(signInOf(t.live)).toBe(null);
    f.say("1", { text: `\u001b]777;open;${page}2\u0007` });
    await wait(5);
    t.leaveSignIn();
    expect(signInOf(t.live)).toBe(null);
  });
  it("a sign-in whose page is open already is followed, and not opened again", async () => {
    const f = fake();
    const t = new Terminal(f.machine, { columns: 80, lines: 20 });
    t.run("agent");
    await wait(5);
    const page = "https://x.com/oauth?code=true&redirect_uri=http%3A%2F%2Flocalhost%3A41234%2Fcallback";
    f.say("1", { text: `\u001b]777;opened;${page}\u0007Opening your browser…\r\nPaste code here: ` });
    await wait(5);
    expect(t.live!.screen.asked).toBe(null);
    expect(signInOf(t.live)).toEqual({ page, port: 41234 });
  });
  it("without a connection it waits for the program, which goes on; one lost sight of is found again", async () => {
    const f = fake();
    let down: Error | null = null;
    const t = new Terminal({ cellRan: () => {}, ask: (a: never) => (down && (a as { op: string }).op === "poll" ? Promise.reject(down) : f.machine.ask(a)) } as Machine);
    const b = t.run("top");
    await wait(5);
    down = new Unreached();
    f.say("1", { text: "a" });
    await wait(2_600);
    expect([going(b), b.away, t.live === b, b.problem]).toEqual([true, true, true, undefined]);
    down = null;
    await wait(2_600);
    f.say("1", { text: "b" });
    await wait(5);
    expect([b.away, b.screen.text().trim()]).toEqual([false, "name? ab"]);
    b.problem = "The machine didn’t answer.";
    t.live = null;
    t.took({ jobs: [{ job: "1", command: "top", text: "", cut: false, done: null, columns: 80, lines: 24, size: 2 }], cwd: "/x" });
    expect([going(b), t.live === b, t.blocks.length]).toEqual([true, true, 1]);
  }, 10_000);
  it("a sign-in link the screen has no room for is still whole", async () => {
    const f = fake();
    const t = new Terminal(f.machine, { columns: 30, lines: 5 });
    t.run("codex");
    await wait(5);
    const page = "https://auth.example.com/authorize?client_id=app_0123456789012345678901234567890123456789&redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fauth";
    f.say("1", { text: `\u001b[?1049h\u001b[HSign in:\r\n\r\n${[0, 1, 2].map((k) => `\u001b[${k + 3};1H\u001b]8;;${page}\u0007${page.slice(k * 30, k * 30 + 30)}\u001b]8;;\u0007`).join("")}` });
    await wait(5);
    expect(t.live!.screen.text()).not.toContain("1455");
    expect(signInOf(t.live)).toEqual({ page, port: 1455 });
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
  it("keys held with others, as every terminal sends them", () => {
    const k = (key: string, ...held: string[]) => keyBytes({ key, ctrlKey: held.includes("ctrl"), altKey: held.includes("alt"), shiftKey: held.includes("shift") });
    expect([k("Home"), k("End"), k("End", "shift"), k("PageUp"), k("PageDown", "ctrl"), k("Delete", "ctrl"), k("F1"), k("F1", "shift"), k("F5"), k("F5", "ctrl"), k("Enter", "shift"), k("Enter", "alt"), k("Backspace", "alt"), k("Tab", "shift")]).toEqual(["\u001b[H", "\u001b[F", "\u001b[1;2F", "\u001b[5~", "\u001b[6;5~", "\u001b[3;5~", "\u001bOP", "\u001b[1;2P", "\u001b[15~", "\u001b[15;5~", "\u001b\r", "\u001b\r", "\u001b\u007f", "\u001b[Z"]);
  });
  it("a line is edited as in bash", () => {
    const e = (key: string, held = "", line = "git commit -m fix", at = 10, kept = "") => {
      const r = edited(line, at, at, { key, ctrlKey: held === "ctrl", altKey: held === "alt" }, kept);
      return r && `${r.line.slice(0, r.at)}|${r.line.slice(r.at)}${r.cut === undefined ? "" : ` cut ${r.cut}`}`;
    };
    expect([e("Home"), e("End"), e("a", "ctrl"), e("e", "ctrl"), e("ArrowLeft"), e("ArrowRight"), e("b", "alt"), e("ArrowRight", "ctrl")]).toEqual(["|git commit -m fix", "git commit -m fix|", "|git commit -m fix", "git commit -m fix|", "git commi|t -m fix", "git commit |-m fix", "git |commit -m fix", "git commit -m| fix"]);
    expect([e("w", "ctrl"), e("u", "ctrl"), e("k", "ctrl"), e("d", "alt"), e("Delete"), e("d", "ctrl"), e("h", "ctrl"), e("y", "ctrl", "ab", 1, "X"), e("End", "", "ab\ncd", 0), e("q", "ctrl")]).toEqual(["git | -m fix cut commit", "| -m fix cut git commit", "git commit| cut  -m fix", "git commit| fix cut  -m", "git commit|-m fix", "git commit|-m fix", "git commi| -m fix", "aX|b", "ab|\ncd", null]);
  });
});
