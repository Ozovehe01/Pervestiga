// The workspace's cloud machine: the agent's shell and file tools on the real program
// (lib/server/pv_machine.py, run here in a temporary folder), and how the server finds or starts one.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { agentRequest, agentRules, hasChanges, keptChanges, makeCall, rulesFor, toolsFor, undoAgent, undoFromKept, readNativeReply, type AgentNote, type AgentUndo } from "@/lib/ai/agent";
import { typed } from "@/lib/ai/agent-machine";
import { actionDetail, agentChanges } from "@/lib/ai/assistant";
import { elsewhere, machineOver, machineRequest, middleCut, plainOutput, type Machine } from "@/lib/ai/machine";
import type { CloudMachine } from "@/lib/server/sandbox";
import { Screen } from "@/lib/run/screen";
import { askMachine, machineName, MachineRefused, MachineSaid } from "@/lib/server/machine";

const PROGRAM = resolve("src/lib/server/pv_machine.py");
const NOTE = "9f000000-0000-4000-8000-0000000000f3";
let dir: string;
let work: string;
const env = () => ({ ...process.env, PV_WORK: join(dir, "work"), PV_MACHINE: join(dir, "machine"), PV_KEPT: join(dir, "kept") });
/** The program asked as the server asks it, the request checked as the route checks it. */
const inside = (body: Record<string, unknown>) =>
  new Promise<Record<string, unknown>>((done, fail) => {
    const p = spawn("python3", [PROGRAM, "ask"], { env: env(), cwd: dir });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("error", fail).on("close", () => done(JSON.parse(out) as Record<string, unknown>));
    p.stdin.end(JSON.stringify(body));
  });
const machine = (): Machine =>
  machineOver(NOTE, async (body) => {
    const { note, fresh: _, ...ask } = machineRequest.parse(body);
    const { ok, said, ...rest } = await inside({ ...ask, space: note });
    if (!ok) throw new Error(String(said));
    return rest;
  });
const undo = (): AgentUndo => ({ added: [], changed: [], note: [] });
const noteWith = (m?: Machine) => ({ machine: m, read: async () => ({ title: "", body: "", cells: [] }) }) as unknown as AgentNote;
const signal = () => new AbortController().signal;

beforeAll(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "pv-machine-")));
  work = join(dir, "work", NOTE);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("what the agent is offered", () => {
  const names = (i: Parameters<typeof toolsFor>[0]) => toolsFor(i).map((t) => t.function.name);
  it("the shell takes try_code's place, only in an app that has it", () => {
    expect(names({})).toContain("try_code");
    expect(names({})).not.toContain("shell");
    expect(names({ machine: true })).toEqual(expect.arrayContaining(["shell", "shell_more", "shell_stop", "read_file", "write_file", "edit_file"]));
    expect(names({ machine: true })).not.toContain("try_code");
    expect(names({ machine: true })).not.toContain("shell_type");
    expect(names({ machine: true, typing: true })).toContain("shell_type");
    const both = names({ machine: true, typing: true, phone: { folders: [] } });
    expect(new Set(both).size).toBe(both.length);
    expect(both).toContain("connect_folder");
  });
  it("the rules never speak of a tool it doesn't have, and stay as they were for older apps", () => {
    const rules = rulesFor({ language: "python", machine: true, noteId: NOTE });
    expect(rules).not.toContain("try_code");
    expect(rules).toContain(`/lab/work/${NOTE}`);
    expect(rulesFor({ language: "python" })).toBe(agentRules("python"));
  });
  it("an app with a machine of its own says where each command runs; the others are offered what they were", () => {
    const shell = (i: Parameters<typeof toolsFor>[0]) => toolsFor(i).find((t) => t.function.name === "shell")!.function;
    const two = { machine: true, phoneMachine: true, phone: { folders: [{ name: "Thesis", canEdit: true }] } };
    expect(shell(two).parameters.required).toEqual(["where", "command", "about"]);
    expect(JSON.stringify(toolsFor({ machine: true }))).not.toMatch(/this phone/);
    expect(shell({ machine: true }).parameters.required).toEqual(["command", "about"]);
    expect(names(two)).toHaveLength(new Set(names(two)).size);
    const rules = rulesFor({ language: "python", noteId: NOTE, ...two });
    expect(rules).toContain("/work/Thesis");
    expect(rules).not.toContain("You can't delete, move or rename files");
    expect(rules).not.toContain("The phone's files are not on this machine");
    expect(rulesFor({ language: "python", noteId: NOTE, machine: true, phone: two.phone })).toContain("The phone's files are not on this machine");
  });
  it("the phone's jobs and side are read back, and what its Undo needs is kept untouched", () => {
    const call = (name: string, a: object) => readNativeReply("python", "", [{ id: "a", type: "function", function: { name, arguments: JSON.stringify(a) } }]).calls[0];
    expect(call("shell", { where: "phone", command: "ls", about: "" })).toEqual({ tool: "shell", where: "phone", command: "ls", about: "" });
    expect(call("shell", { where: "moon", command: "ls", about: "" })).not.toHaveProperty("where", "moon");
    expect(call("shell_more", { job: "p12" })).toEqual({ tool: "shell_more", job: "p12" });
    const phoneMachine = { mark: "7", files: ["a.csv"] };
    expect(agentChanges.parse({ added: [], changed: [], note: [], phoneMachine }).phoneMachine).toEqual(phoneMachine);
    // Android leaves out what is null: a command still running has no exit code.
    expect(actionDetail.parse({ kind: "terminal", command: "ls", output: "" })).toEqual({ kind: "terminal", command: "ls", output: "", exit: null });
  });
  it("its calls are read, and a step with them can be sent back", () => {
    const reply = readNativeReply("python", "Looking", [{ id: "a", type: "function", function: { name: "shell", arguments: JSON.stringify({ command: " ls ", about: "Listing" }) } }]);
    expect(reply.calls).toEqual([{ tool: "shell", command: "ls", about: "Listing" }]);
    const base = { request: "x", language: "python", title: "", note: "", machine: true };
    expect(agentRequest.safeParse({ ...base, steps: [{ message: "m", calls: reply.calls, results: ["ok"] }] }).success).toBe(true);
  });
});

describe("the agent at work", () => {
  it("writes a program, runs its test, reads the failure, fixes it, and one Undo takes it all back", async () => {
    const note = noteWith(machine());
    const u = undo();
    execFileSync("mkdir", ["-p", work]);
    writeFileSync(join(work, "mine.txt"), "mine");
    const made = await makeCall({ tool: "write_file", path: "calc/add.py", text: "def add(a, b):\n    return a - b\n" }, note, u, signal());
    expect(made.action).toMatchObject({ text: "Created add.py · 2 lines", detail: { kind: "diff", before: "" } });
    const live: string[] = [];
    const test = { tool: "shell", command: "cd calc && python3 -c 'import add; assert add.add(2, 2) == 4, \"2 + 2 is not 4\"'", about: "Testing add" } as const;
    const bad = await makeCall(test, note, u, signal(), undefined, (l) => live.push(l.output));
    expect(bad.action).toMatchObject({ tone: "fail", detail: { kind: "terminal", exit: 1 } });
    expect(bad.action.text).toMatch(/^Testing add · failed: AssertionError: 2 \+ 2 is not 4/);
    expect(bad.result).toMatch(/^Exit code 1 after/);
    expect(live.length).toBeGreaterThan(0);
    // The shell is in calc now, and the file tools go by it.
    const read = await makeCall({ tool: "read_file", path: "add.py" }, note, u, signal());
    expect(read.result).toContain("2\t    return a - b");
    const fixed = await makeCall({ tool: "edit_file", path: "add.py", find: "a - b", replace: "a + b" }, note, u, signal());
    expect(fixed.action.text).toBe("Edited add.py · line 2");
    const good = await makeCall({ ...test, command: test.command.replace("cd calc && ", "") }, note, u, signal());
    expect(good.action.tone).toBe("ok");
    const more = await makeCall({ tool: "shell", command: "echo data > ../out.csv; rm ../mine.txt", about: "Saving" }, note, u, signal());
    expect(more.action.text).toMatch(/2 files changed$/);
    expect(more.result).toContain("added out.csv");
    expect(more.result).toContain("deleted mine.txt");

    // Kept with the turn and undone after a reload, as the page does it.
    const kept = agentChanges.parse(JSON.parse(JSON.stringify(keptChanges(u))));
    expect(hasChanges(kept)).toBe(true);
    await undoAgent(noteWith(machine()), undoFromKept(kept));
    expect(readFileSync(join(work, "mine.txt"), "utf8")).toBe("mine");
    expect(existsSync(join(work, "calc"))).toBe(false);
    expect(existsSync(join(work, "out.csv"))).toBe(false);
  }, 30_000);

  it("only looking leaves nothing to undo", async () => {
    const u = undo();
    await makeCall({ tool: "shell", command: "cd ~; ls", about: "Looking" }, noteWith(machine()), u, signal());
    expect(hasChanges(keptChanges(u))).toBe(false);
  });

  it("a job left running is read on from where it was, and stopped", async () => {
    const note = noteWith(machine());
    const u = undo();
    const a = await makeCall({ tool: "shell", command: "echo up; sleep 6; echo later; sleep 60", about: "Starting it", background: true }, note, u, signal());
    expect(a.result).toMatch(/^Running in the background as job (\d+)/);
    expect(a.action.text).toBe("Starting it · running");
    const job = /job (\d+)/.exec(a.result)![1]!;
    await new Promise((r) => setTimeout(r, 5_500));
    const b = await makeCall({ tool: "shell_stop", job }, note, u, signal());
    expect(b.action.text).toBe("Starting it · stopped");
    expect(b.result).toContain("later");
    expect(b.result).not.toContain("up\n");
  }, 30_000);

  it("a program that asks is answered: it opens in a terminal, and the agent types to it", async () => {
    const note = noteWith(machine());
    const u = undo();
    const opened = await makeCall({ tool: "shell", command: `python3 -c "n=input('name? '); print('\\033[1mhello\\033[0m', n); input('more? ')"`, about: "Asking", interactive: true }, note, u, signal());
    expect(opened.result).toMatch(/^Open in a terminal as job \d+/);
    expect(opened.result).toMatch(/name\?$/);
    const job = /job (\d+)/.exec(opened.result)![1]!;
    const next = await makeCall({ tool: "shell_type", job, text: "Ada", keys: ["enter"] }, note, u, signal());
    expect(next.result).toContain("name? Ada\nhello Ada\nmore?");
    const end = await makeCall({ tool: "shell_type", job, text: "", keys: ["ctrl-c"] }, note, u, signal());
    expect(end.result).toMatch(/^Exit code 130 after/);
  }, 30_000);
  it("a whole-screen program is used as a person uses it: what is highlighted is told, and it scrolls and clicks", async () => {
    const note = noteWith(machine());
    const u = undo();
    writeFileSync(join(dir, "menu.py"), `import curses
def main(w):
    curses.curs_set(0); curses.mousemask(curses.ALL_MOUSE_EVENTS); on = 0; said = ""
    while True:
        w.erase()
        for i, name in enumerate(["Ask first", "Full access", "Read only"]): w.addstr(i + 1, 2, name, curses.A_REVERSE if i == on else 0)
        w.addstr(6, 2, said); w.refresh(); k = w.getch()
        if k == curses.KEY_DOWN: on += 1
        elif k == curses.KEY_MOUSE:
            m = curses.getmouse(); said = "wheel" if m[4] & curses.BUTTON4_PRESSED else "click"
            if said == "click": on = m[2] - 1
curses.wrapper(main)
`);
    const opened = await makeCall({ tool: "shell", command: `python3 ${join(dir, "menu.py")}`, about: "Choosing", interactive: true }, note, u, signal());
    expect(opened.result).toContain('Highlighted: "Ask first"');
    const job = /job (\d+)/.exec(opened.result)![1]!;
    expect((await makeCall({ tool: "shell_type", job, text: "", keys: ["down"] }, note, u, signal())).result).toContain('Highlighted: "Full access"');
    // The user's terminal has made it their phone's size: the agent's picture of it is right all the same.
    await machine().ask({ op: "type", job, text: "\u001b[8;12;40t" });
    const clicked = await makeCall({ tool: "shell_type", job, text: "", keys: ["click:Read only"] }, note, u, signal());
    expect(clicked.result).toContain('Highlighted: "Read only"');
    expect(clicked.result).toMatch(/click$/);
    expect((await makeCall({ tool: "shell_type", job, text: "", keys: ["scroll-up"] }, note, u, signal())).result).toMatch(/wheel$/);
    await expect(makeCall({ tool: "shell_type", job, text: "", keys: ["click:Nothing"] }, note, u, signal())).resolves.toMatchObject({ result: expect.stringContaining("isn’t on its screen") });
    await makeCall({ tool: "shell_stop", job }, note, u, signal());
  }, 30_000);
  it("keys are sent as a terminal sends them", () => {
    expect(typed("a\nb", ["enter", "Ctrl+C", "up", "tab", "x"])).toBe("a\rb\r\u0003\u001b[A\tx");
    expect(typed("", ["down", "Esc"], true)).toBe("\u001bOB\u001b");
    expect(typed("", ["shift-tab", "Alt+Enter", "ctrl-left", "End", "PgUp", "F5", "ctrl shift up", "alt-b", "space", "shift-a"])).toBe("\u001b[Z\u001b\r\u001b[1;5D\u001b[F\u001b[5~\u001b[15~\u001b[1;6A\u001bb A");
    expect(() => typed("", ["continue"])).toThrow("There is no key “continue”");
    // Scrolled and clicked as the program takes it.
    const s = new Screen(20, 5);
    expect(typed("", ["scroll-up"], false, s)).toBe("\u001b[5~");
    s.feed("\u001b[?1049h\u001b[2;3H日 Yes, go");
    expect(typed("", ["Scroll-Down"], false, s)).toBe("\u001b[B".repeat(10));
    expect(() => typed("", ["click:Yes, go"], false, s)).toThrow("doesn’t take clicks");
    s.feed("\u001b[?1000h\u001b[?1006h");
    expect(typed("", ["click:Yes, go"], false, s)).toBe("\u001b[<0;6;2M\u001b[<0;6;2m");
    expect(() => typed("", ["click:No"], false, s)).toThrow("isn’t on its screen");
  });

  it("Stop stops the command too", async () => {
    const m = machine();
    const c = new AbortController();
    setTimeout(() => c.abort(), 1_200);
    await makeCall({ tool: "shell", command: "echo on; sleep 77", about: "" }, noteWith(m), undo(), c.signal);
    await vi.waitFor(async () => expect((await m.ask({ op: "jobs" })).jobs.at(-1)?.done?.why).toBe("stopped"), { timeout: 12_000, interval: 300 });
  }, 40_000);

  it("a refusal comes back as words, not a crash", async () => {
    const r = await makeCall({ tool: "read_file", path: "nope.txt" }, noteWith(machine()), undo(), signal());
    expect(r.result).toBe("That call failed: There is no nope.txt.");
  });
});

describe("where a command says it runs", () => {
  const at = (c: string) => elsewhere(c, ["T4", "A100", "A100-80GB"]);
  it("only at its very start, and anything else is an ordinary command", () => {
    expect(at("gpu python3 train.py --gpu 1")).toEqual({ on: "gpu", command: "python3 train.py --gpu 1" });
    expect(at("gpu 1.5h A100-80gb python3 a.py\necho b")).toEqual({ on: "gpu", seconds: 5400, card: "A100-80GB", command: "python3 a.py\necho b" });
    expect(at("gpu t4 30m nvidia-smi")).toEqual({ on: "gpu", seconds: 1800, card: "T4", command: "nvidia-smi" });
    expect(at("gpu")).toEqual({ on: "gpu", command: "" });
    expect(at("on test1 make -j")).toEqual({ on: "test1", command: "make -j" });
    for (const c of ["ls", "gpustat", "cd x && gpu ls", "one two", "on", "on A b", "echo on test1"]) expect(at(c), c).toBeNull();
  });
});

describe("output as a person reads it", () => {
  it("colours go, a progress bar shows as it ended, long output keeps its start and end", () => {
    expect(plainOutput("\u001b[1;32mok\u001b[0m\r\n10%\r50%\r100%\n\u001b]0;t\u0007x\u0008")).toBe("ok\n100%\nx");
    const cut = middleCut(Array.from({ length: 500 }, (_, i) => `line ${i}`).join("\n"), 1_000);
    expect(cut.length).toBeLessThanOrEqual(1_000);
    expect(cut).toMatch(/^line 0\n[\s\S]*lines not shown[\s\S]*line 499$/);
  });
});

describe("the server's side", () => {
  const USER = "9f000000-0000-4000-8000-0000000000f1";
  const fake = (log: string[]): CloudMachine => ({
    put: async (p) => void log.push(`put ${p.replace(/\.\w{8}$/, "")}`),
    readAgain: async () => void log.push("reload"),
    end: () => void log.push("end"),
    exec: async (cmd, opts) => {
      if (!opts?.input) return void log.push(cmd.join(" ").includes(" update") ? "update" : "place"), { out: "", err: "", code: 0 };
      const asked = JSON.parse(opts!.input!) as { op: string };
      log.push(`${asked.op}${opts?.env?.HF_TOKEN ? " +key" : ""}`);
      return { out: JSON.stringify(await inside(asked)), err: "", code: 0 };
    },
  });
  const none = async () => null;
  const deps = (over: Record<string, unknown>) => ({ env: async () => ({ HF_TOKEN: "x" }), others: async () => [], gpu: async () => new Response(null, { status: 429 }), ...over }) as unknown as Parameters<typeof askMachine>[2];
  const ask = (a: Record<string, unknown>) => machineRequest.parse({ note: NOTE, ...a });

  it("finds the one running; the terminal looking on never starts one", async () => {
    const log: string[] = [];
    const start = vi.fn(async () => fake(log));
    expect(await askMachine(USER, ask({ op: "jobs" }), deps({ find: none, start }))).toEqual({ jobs: [], cwd: "", asleep: true });
    expect(start).not.toHaveBeenCalled();
    const there = vi.fn(async () => fake(log));
    const r = await askMachine(USER, ask({ op: "run", command: "echo hi", wait: 10 }), deps({ find: there, start }));
    expect(r).toMatchObject({ text: "hi\n", done: { exit: 0 } });
    expect(there).toHaveBeenCalledWith(machineName(USER));
    expect(machineName(USER).length).toBeLessThan(64);
    expect(start).not.toHaveBeenCalled();
    expect(log).toEqual(["run +key"]); // the user's own key goes with commands only
  });
  it("starts one when there is none, as often as it takes", async () => {
    const log: string[] = [];
    await askMachine(USER, ask({ op: "read", path: "x" }), deps({ find: none, start: async () => fake(log) })).catch((e: unknown) => expect(e).toBeInstanceOf(MachineSaid));
    expect(log).toEqual(["put /opt/pv/pv_shell.sh", "put /opt/pv/pv_complete.sh", "put /opt/pv/pv_get.sh", "put /opt/pv/pv_gh.py", "put /opt/pv/machine.py", "place", "read"]);
  });
  it("a deploy's new program is given to the machine that runs, which goes on; its name doesn't change", async () => {
    const log: string[] = [];
    let has = "old";
    const m = fake(log);
    const find = async () => ({
      ...m,
      exec: async (cmd: string[], opts?: { input?: string }) => {
        const wants = /= (\w{12}) \]/.exec(cmd.join(" "))?.[1];
        if (opts?.input && has !== wants) return { out: "", err: "", code: 97 };
        if (!opts?.input) has = /printf %s (\w{12}) > /.exec(cmd.join(" "))![1]!;
        return m.exec(cmd, opts);
      },
    });
    const start = vi.fn();
    const r = await askMachine(USER, ask({ op: "run", command: "echo hi", wait: 10 }), deps({ find, start }));
    expect(r).toMatchObject({ text: "hi\n", done: { exit: 0 } });
    expect(log.slice(-2)).toEqual(["update", "run +key"]);
    log.length = 0;
    await askMachine(USER, ask({ op: "jobs" }), deps({ find, start }));
    expect(log).toEqual(["jobs"]);
    expect(start).not.toHaveBeenCalled();
    // What runs on machines of now is found by this name. Another ends it for everyone: see FORM.
    expect(machineName(USER)).toBe(`machine-${USER}-6cf21c44`);
  });
  it("a machine beside the user's own: its jobs say so, it starts in the same folder, and it is ended by its name", async () => {
    const own: string[] = [];
    const other: string[] = [];
    let there = false;
    const start = vi.fn(async () => ((there = true), fake(other)));
    const find = async (name: string) => (name === machineName(USER) ? fake(own) : there ? fake(other) : null);
    const d = deps({ find, start, others: async () => (there ? [{ on: "test1", machine: fake(other) }] : []) });
    const r = await askMachine(USER, ask({ op: "run", command: "on test1 echo hi", wait: 10 }), d);
    expect(r).toMatchObject({ text: "hi\n", done: { exit: 0 }, running: [] });
    expect(r.job).toMatch(/^\d+@test1$/);
    expect(start).toHaveBeenCalledWith(USER, expect.objectContaining({ name: machineName(USER, "test1"), on: "test1", lifeSec: 86_400 }));
    expect(machineName(USER, "abcdefghij").length).toBeLessThanOrEqual(64);
    expect(other.slice(-3)).toEqual(["settle", "reload", "run +key"]);
    expect(await askMachine(USER, ask({ op: "poll", job: r.job }), d)).toMatchObject({ job: r.job, text: "hi\n" });
    const seen = (await askMachine(USER, ask({ op: "jobs" }), d)).jobs as Record<string, unknown>[];
    expect(seen.map((j) => j.job)).toContain(r.job);
    expect(seen.every((j) => !("began" in j))).toBe(true);
    await expect(askMachine(USER, ask({ op: "run", command: "on test1 off" }), d)).rejects.toThrow("Machine test1 stopped.");
    expect(other.at(-1)).toBe("end");
    await expect(askMachine(USER, ask({ op: "run", command: "on test1" }), d)).rejects.toThrow("Put a command after the name");
    there = false;
    await expect(askMachine(USER, ask({ op: "poll", job: r.job }), d)).rejects.toThrow("Machine test1 ended.");
  }, 20_000);
  it("a GPU: its hours are asked for first, given back when it can't start, and one is used again", async () => {
    const log: string[] = [];
    const run = (command: string, over: object = {}) => ask({ op: "run", command, wait: 10, ...over });
    const start = vi.fn(async () => fake(log));
    const back = vi.fn(async () => {});
    const gpu = vi.fn(async (w: { seconds: number }) => ({ seconds: w.seconds, back }));
    // Refused: nothing starts.
    await expect(askMachine(USER, run("gpu python3 x.py"), deps({ find: none, start }))).rejects.toBeInstanceOf(MachineRefused);
    expect(start).not.toHaveBeenCalled();
    await askMachine(USER, run("gpu 90m a100 echo hi", { gpuOk: true }), deps({ find: none, start, gpu }));
    expect(gpu).toHaveBeenLastCalledWith({ note: NOTE, card: "A100", seconds: 5400, agent: { gpuOk: true } });
    expect(start).toHaveBeenCalledWith(USER, expect.objectContaining({ gpu: "A100", lifeSec: 5400, on: "gpu" }));
    // The user's own terminal asks for itself; the Assistant in an older app is taken to have no yes.
    await askMachine(USER, run("gpu echo hi", { tty: { columns: 80, lines: 24 } }), deps({ find: none, start, gpu }));
    expect(gpu).toHaveBeenLastCalledWith(expect.objectContaining({ card: "T4", seconds: 3600, agent: null }));
    await askMachine(USER, run("gpu echo hi"), deps({ find: none, start, gpu }));
    expect(gpu).toHaveBeenLastCalledWith(expect.objectContaining({ agent: { gpuOk: false } }));
    await askMachine(USER, run("gpu 99h echo hi", { gpuOk: true }), deps({ find: none, start, gpu }));
    expect(gpu).toHaveBeenLastCalledWith(expect.objectContaining({ seconds: 12 * 3600 }));
    expect(back).not.toHaveBeenCalled();
    await expect(askMachine(USER, run("gpu echo hi", { gpuOk: true }), deps({ find: none, gpu, start: async () => Promise.reject(new Error("no room")) }))).rejects.toThrow("no room");
    expect(back).toHaveBeenCalledTimes(1);
    // One is running: used while it has time left, replaced when another card is asked for, never while it is busy.
    const card = (is: object) => async (name: string) => (name === machineName(USER, "gpu") ? { ...fake(log), exec: async (cmd: string[], opts?: { input?: string }) => ((JSON.parse(opts!.input!) as { op: string }).op === "settle" ? { out: JSON.stringify({ ok: true, ...is }), err: "", code: 0 } : fake(log).exec(cmd, opts)) } : null);
    gpu.mockClear();
    await askMachine(USER, run("gpu echo hi", { gpuOk: true }), deps({ find: card({ free: true, left: 900, gpu: "T4" }), start, gpu }));
    expect(gpu).not.toHaveBeenCalled();
    await expect(askMachine(USER, run("gpu H100 echo hi", { gpuOk: true }), deps({ find: card({ free: false, left: 900, gpu: "T4" }), start, gpu }))).rejects.toThrow("Your T4 GPU is in use (15 min left)");
    expect(gpu).not.toHaveBeenCalled();
  }, 30_000);
  it("two starting at once share one; any other failure is said", async () => {
    let n = 0;
    const later = async () => (n++ ? fake([]) : null);
    const r = await askMachine(USER, ask({ op: "run", command: "true", wait: 5 }), deps({ find: later, start: async () => "taken" }));
    expect(r).toMatchObject({ done: { exit: 0 } });
    await expect(askMachine(USER, ask({ op: "run", command: "ls" }), deps({ find: none, start: async () => Promise.reject(new Error("no room")) }))).rejects.toThrow("no room");
  });
  it("reads the storage again after a cell ran, but not while a job has files open", async () => {
    const log: string[] = [];
    const there = async () => fake(log);
    await askMachine(USER, ask({ op: "run", command: "sleep 20", wait: 0, fresh: true }), deps({ find: there }));
    expect(log).toEqual(["settle", "reload", "run +key"]);
    log.length = 0;
    await askMachine(USER, ask({ op: "mark" }), deps({ find: there }));
    expect(log).toEqual(["settle", "mark"]);
    const job = String(((await inside({ op: "jobs", space: NOTE })).jobs as { job: string }[]).at(-1)!.job);
    await inside({ op: "stop", space: NOTE, job });
  }, 20_000);
});
