// Runs on the user's own Hugging Face account: the price and the question before anything starts,
// the job that is asked for, and following, stopping and losing it. Hugging Face is a stand-in; what
// the job does on the machine is tested in tests/pv_own_test.py.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OWN_GPUS } from "@/lib/run/place";
import { parseDirectives, type Gpu } from "@/lib/run/server-languages";
import { jobEnded, jobLive, jobRequest, startJob, stopJob } from "@/lib/server/hf-jobs";
import { forgetPrices, mostItCosts, ownMachine, ownPackages, ownPlan, ownRefusal, type OwnMachine } from "@/lib/server/own-account";

const HARDWARE = [
  { name: "cpu-upgrade", cpu: "8 vCPU", ram: "32 GB", accelerator: null, unitCostUSD: 0.0005, unitLabel: "minute" },
  ...[["t4-small", "T4", "16 GB", 0.006667], ["a10g-small", "A10G", "24 GB", 0.016667], ["l40sx1", "L40S", "48 GB", 0.03], ["a100-large", "A100", "80 GB", 0.041667]].map(([name, model, vram, unitCostUSD]) => ({ name, cpu: "4 vCPU", ram: "15 GB", accelerator: { model, vram }, unitCostUSD, unitLabel: "minute" })),
];
const fetchBefore = globalThis.fetch;
const net = vi.fn<typeof fetch>();
const json = (v: unknown, s = 200) => new Response(JSON.stringify(v), { status: s });
const d = (code: string) => parseDirectives("python", code);
const access = { token: "tok", user: "ada" };
const T4: OwnMachine = { flavor: "t4-small", name: "T4 GPU, 16 GB", perMinute: 0.006667 };
const REF = "hf:ada/job1";

beforeEach(() => {
  forgetPrices();
  net.mockReset().mockResolvedValue(json(HARDWARE));
  vi.stubGlobal("fetch", net);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.unstubAllGlobals());

describe("the machine and its price", () => {
  it("has one for everything the picker offers, in words, at Hugging Face's price now", async () => {
    for (const g of OWN_GPUS) expect(await ownMachine(g.id === "none" ? null : (g.id as Gpu))).toHaveProperty("perMinute");
    expect(await ownMachine("T4")).toEqual(T4);
    expect(await ownMachine(null)).toMatchObject({ name: "8 processor cores, 32 GB of memory" });
    expect(net).toHaveBeenCalledTimes(1);
  });

  it("no price, or one it can't read, means no run", async () => {
    net.mockResolvedValue(json({}, 500));
    expect(await ownMachine("T4")).toHaveProperty("problem");
    net.mockResolvedValue(json([{ ...HARDWARE[1], unitLabel: "hour" }]));
    expect(await ownMachine("T4")).toHaveProperty("problem");
    net.mockResolvedValue(json(HARDWARE.slice(0, 1)));
    forgetPrices();
    expect(await ownMachine("T4")).toHaveProperty("problem");
    expect(await ownMachine("H100")).toEqual({ problem: expect.stringContaining("no H100") });
  });

  it("the most it costs is the whole time the job may take, rounded up", () => {
    expect(mostItCosts(T4, 3600)).toBe(0.47); // 70 min
    expect(ownPlan(T4, 3600, [], true)).toMatchObject({ cost: "$0.40 an hour, about $0.47 at most, billed to you by Hugging Face. It uses none of your GPU runs.", ok: true });
    expect(ownPlan(T4, 3600, [], false)).toMatchObject({ ok: false, offer: "hf-jobs" });
  });

  it("what isn't there is said first: /lab, and a run of nearly a day", () => {
    for (const code of ['torch.save(m, "/lab/m.pt")', "!ls /lab", 'os.environ["PV_LAB"]', "p = f'/lab/{x}'"]) expect(ownRefusal(code, d(code))).toMatch(/lab/);
    for (const code of ["# saved in /lab before\nx", 'open("data/lab/x")', 'get("https://example.org/lab/x")']) expect(ownRefusal(code, d(code))).toBeNull();
    expect(ownRefusal("x", d("# timeout: 23.5h\nx"))).toMatch(/23 h/);
  });
});

describe("what is installed there", () => {
  const pkgs = (code: string) => ownPackages(code, d(code)).map((p) => p.replace(/==.*/, ""));
  it("what the code imports, at the server's versions, and what that loads later", () => {
    const got = ownPackages("import torch, os\nfrom transformers import Trainer\nimport cv2, sklearn", d("import torch, os\nfrom transformers import Trainer\nimport cv2, sklearn"));
    expect(got).toEqual(expect.arrayContaining([expect.stringMatching(/^torch==/), expect.stringMatching(/^transformers==/), expect.stringMatching(/^accelerate==/), expect.stringMatching(/^opencv-python-headless==/), expect.stringMatching(/^scikit-learn==/)]));
    expect(got.some((p) => /^(os|tensorflow)/.test(p))).toBe(false);
  });
  it("the cell's own # pip: line wins, a module nobody has isn't installed, and Keras gets an engine", () => {
    const code = "# pip: numpy==2.0.0 rich\nimport numpy, rich, my_helper";
    expect(ownPackages(code, { packages: ["numpy==2.0.0", "rich"], auto: [] })).toEqual(["numpy==2.0.0", "rich", expect.stringMatching(/^pandas==/), expect.stringMatching(/^matplotlib==/), expect.stringMatching(/^pillow==/)]);
    expect(pkgs("import keras")).toContain("tensorflow[and-cuda]");
    expect(pkgs("import torch, keras")).not.toContain("tensorflow[and-cuda]");
    expect(pkgs("df.to_excel('a.xlsx')")).toContain("openpyxl");
  });
});

describe("the job", () => {
  const start = (code: string) => startJob(access, code, d(code), T4, { HF_TOKEN: "read-only" }, { callback: "https://app/api/runs/1/complete", token: "secret" });

  it("is asked for on their account, stopped by Hugging Face at the time paid for, with nothing private outside its secrets", async () => {
    net.mockResolvedValue(json({ id: "job1", status: { stage: "SCHEDULING" } }));
    expect(await start("# timeout: 1h\nprint('mine')")).toBe(REF);
    const [url, init] = net.mock.calls[0]!;
    expect(url).toBe("https://huggingface.co/api/jobs/ada");
    expect((init!.headers as Record<string, string>).authorization).toBe("Bearer tok");
    const { secrets, ...rest } = JSON.parse(String(init!.body)) as ReturnType<typeof jobRequest>;
    expect(rest).toMatchObject({ flavor: "t4-small", timeoutSeconds: 4200, dockerImage: "python:3.12", arguments: [] });
    expect(JSON.stringify(rest)).not.toMatch(/mine|secret"|read-only|tok"/);
    expect(JSON.stringify(secrets)).not.toContain('"tok"');
    const files = JSON.parse(gunzipSync(Buffer.from((secrets as Record<string, string>).PV_BUNDLE!, "base64")).toString()) as Record<string, string>;
    expect(Object.keys(files).sort()).toEqual([".job.json", "main.py", "pv_capture.py", "pv_get.sh", "pv_job.py", "pv_own.py"]);
    expect(JSON.parse(files[".job.json"]!)).toMatchObject({ callback: "https://app/api/runs/1/complete", token: "secret", log: true });
  });

  it("says why Hugging Face refused, in words", async () => {
    net.mockResolvedValue(json({ error: "Pre-paid credit balance is insufficient" }, 402));
    await expect(start("x")).rejects.toThrow(/needs credit there \(Pre-paid credit balance is insufficient\)/);
    net.mockResolvedValue(json({}, 401));
    await expect(start("x")).rejects.toThrow(/Allow it again/);
    const long = Array.from({ length: 9000 }, (_, i) => `x${i} = ${Math.sin(i)}`).join("\n");
    await expect(start(long)).rejects.toThrow(/too long/);
  });

  it("is over only when Hugging Face says so", async () => {
    const at = (stage: string, message?: string) => net.mockResolvedValue(json({ id: "job1", status: { stage, message } }));
    for (const s of ["SCHEDULING", "RUNNING", "SOMETHING_NEW"]) (at(s), expect(await jobEnded(REF, access)).toBeNull());
    at("ERROR", "Job timeout");
    expect(await jobEnded(REF, access)).toBe("The run ended on Hugging Face without sending its result: Job timeout.");
    at("CANCELED");
    expect(await jobEnded(REF, access)).toMatch(/stopped on Hugging Face/);
    net.mockRejectedValue(new Error("offline"));
    expect(await jobEnded(REF, access)).toBeNull();
    net.mockResolvedValue(json({}, 404));
    expect(await jobEnded(REF, access)).toMatch(/no longer/);
    expect(await jobEnded(REF, null)).toMatch(/permission/);
  });

  it("tells what it is doing from its log, which stays open", async () => {
    const line = (data: string) => `event: log\ndata: ${JSON.stringify({ data, timestamp: "t" })}\n\n`;
    const all = Buffer.from(line("===== Job started") + line('PV-STATUS {"phase":"running","elapsedSec":1}') + line("noise") + line('PV-STATUS {"phase":"running","elapsedSec":9,"line":"é"}') + line('PV-STATUS {"cut'));
    const asked: string[] = [];
    const server = createServer((q, r) => {
      asked.push(q.url!);
      r.writeHead(200, { "content-type": "text/event-stream" });
      r.write(all.subarray(0, 100));
      setTimeout(() => r.write(all.subarray(100)), 50); // and never ended
    });
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const real = fetchBefore;
    net.mockImplementation((u, init) => real(String(u).replace("https://huggingface.co", `http://127.0.0.1:${(server.address() as AddressInfo).port}`), init));
    try {
      const t = Date.now();
      expect(await jobLive(REF, access, 3000)).toEqual({ phase: "running", elapsedSec: 9, line: "é" });
      expect(Date.now() - t).toBeLessThan(2000);
      expect(asked).toEqual(["/api/jobs/ada/job1/logs?tail=5"]);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  it("is stopped there, and it is known when it couldn't be", async () => {
    net.mockResolvedValue(json({}));
    expect(await stopJob(REF, access)).toBe(true);
    expect([net.mock.calls[0]![0], net.mock.calls[0]![1]!.method]).toEqual(["https://huggingface.co/api/jobs/ada/job1/cancel", "POST"]);
    net.mockResolvedValue(json({}, 403));
    expect(await stopJob(REF, access)).toBe(false);
    expect(await stopJob(REF, null)).toBe(false);
  });
});
