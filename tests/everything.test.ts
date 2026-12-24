// Everything in an account as one zip (lib/files/everything.ts, lib/data/everything.ts): each note's folder,
// what goes in it, and that nothing is left out without being said.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { folderName, noteFolders } from "@/lib/files/everything";
import { zip, zipper } from "@/lib/files/zip";

const files = new Map<string, Uint8Array>();
const failing = new Map<string, { times: number; statusCode: string }>();
const tables: Record<string, Record<string, unknown>[]> = {};
const db = {
  auth: { getSession: async () => ({ data: { session: { user: { id: "me" } } } }) },
  from: (name: string) => {
    let rows = [...(tables[name] ?? [])];
    const q = {
      select: () => q,
      order: () => q,
      is: (k: string, v: unknown) => ((rows = rows.filter((r) => (r[k] ?? null) === v)), q),
      eq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), q),
      range: async (a: number, b: number) => ({ data: rows.slice(a, b + 1), error: null }),
      single: async () => ({ data: rows[0], error: null }),
    };
    return q;
  },
  storage: {
    from: (bucket: string) => ({
      list: async (folder: string) => ({ data: [...files.keys()].filter((k) => k.startsWith(`${bucket}/${folder}/`)).map((k) => ({ name: k.split("/").at(-1)! })), error: null }),
      download: async (path: string) => {
        const f = failing.get(path);
        if (f && f.times-- > 0) return { data: null, error: { message: "no", statusCode: f.statusCode } };
        const bytes = files.get(`${bucket}/${path}`);
        return bytes ? { data: new Blob([bytes as BlobPart]), error: null } : { data: null, error: { message: "Object not found", statusCode: "404" } };
      },
    }),
  },
};
vi.mock("@/lib/data/supabase/client", () => ({ supabase: () => db }));
const { listEverything, takeEverything } = await import("@/lib/data/everything");

const text = (s: string) => new TextEncoder().encode(s);
/** What a stored zip holds, read from its central directory. */
function unzip(z: Uint8Array): Map<string, string> {
  const v = new DataView(z.buffer, z.byteOffset, z.length);
  const out = new Map<string, string>();
  let at = v.getUint32(z.length - 22 + 16, true);
  for (let n = v.getUint16(z.length - 22 + 10, true); n > 0; n--) {
    const [size, name, local] = [v.getUint32(at + 24, true), v.getUint16(at + 28, true), v.getUint32(at + 42, true)];
    const start = local + 30 + v.getUint16(local + 26, true);
    out.set(new TextDecoder().decode(z.subarray(at + 46, at + 46 + name)), new TextDecoder().decode(z.subarray(start, start + size)));
    at += 46 + name;
  }
  return out;
}

describe("folders", () => {
  it("keep the title in any alphabet, without what a disk can't hold", () => {
    expect(folderName("Annealing: 600/700 °C?")).toBe("Annealing 600 700 °C");
    expect(folderName("実験 1")).toBe("実験 1");
    expect(folderName("..hidden. ")).toBe("hidden");
    expect(folderName(" /// ")).toBe("Untitled");
    expect([...folderName("😀".repeat(200))]).toHaveLength(80);
  });
  it("Project/Note, each used once whatever its capitals, and never the data folder", () => {
    const n = (id: string, title: string, project_id: string | null = null) => ({ id, title, project_id });
    const to = noteFolders([n("1", "Run"), n("2", "run"), n("3", "Run", "p"), n("4", "Data"), n("5", "Lost", "gone")], [{ id: "p", name: "Steel" }, { id: "q", name: "steel" }]);
    expect(Object.fromEntries(to)).toEqual({ 1: "Run", 2: "run 2", 3: "Steel/Run", 4: "Data 2", 5: "Lost" });
  });
});

it("a zip made a file at a time is the same as one made at once", () => {
  const when = new Date(2026, 11, 24, 12);
  const all = [{ name: "a/note.md", data: text("one") }, { name: "données/β.csv", data: text("1,2") }];
  const z = zipper(when);
  const parts = [...all.flatMap((f) => z.add(f.name, f.data)), ...z.end()];
  expect(Buffer.concat(parts)).toEqual(Buffer.from(zip(all, when)));
  expect([...unzip(zip(all, when))]).toEqual([["a/note.md", "one"], ["données/β.csv", "1,2"]]);
});

describe("the whole account", () => {
  const run = { outcome: "ok", stdout: "done\n", stderr: "", error_line: null, line: null, ms: 1, where: "server", code_hash: "h", ran_at: "2026-12-01T00:00:00.000Z", outputs: { dir: "me/n1/c1", items: [{ kind: "image", files: { png: "1.png" } }], notes: [] } };
  beforeEach(() => {
    files.clear();
    failing.clear();
    tables.projects = [{ id: "p", name: "Steel" }];
    tables.notes = [
      { id: "n1", title: "Annealing", project_id: "p", notes: "Does it soften?", outcome: "success", deleted_at: null },
      { id: "n2", title: "Thrown away", project_id: null, notes: "", outcome: null, deleted_at: "2026-12-01" },
    ];
    tables.cells = [{ id: "c1", note_id: "n1", filename: "fit.py", language: "python", content: "print('done')", position: 0, note_before: "I expect so", note_after: "It did", last_run: run }];
    files.set("run-outputs/me/n1/c1/1.png", text("PNG"));
    files.set("datasets/me/iris.csv", text("a,b"));
  });
  const take = async () => {
    const steps: string[] = [];
    const got = await takeEverything(await listEverything(), (a, b) => steps.push(`${a}/${b}`));
    return { ...got, steps, held: unzip(new Uint8Array(await got.zip.arrayBuffer())) };
  };

  it("has each note's words, code, results and figures, and the data files; not what was deleted", async () => {
    const { held, lost, steps } = await take();
    expect([...held.keys()].sort()).toEqual(["Steel/Annealing/files/cell1-1.png", "Steel/Annealing/note.ipynb", "Steel/Annealing/note.md", "data/iris.csv"]);
    for (const said of ["Does it soften?", "I expect so", "print('done')", "It did"]) expect(held.get("Steel/Annealing/note.md")).toContain(said);
    expect(held.get("data/iris.csv")).toBe("a,b");
    expect([lost, steps]).toEqual([[], ["0/2", "1/2", "2/2"]]);
  });
  it("names a file that is no longer stored, and still gives the rest", async () => {
    files.delete("run-outputs/me/n1/c1/1.png");
    const { held, lost } = await take();
    expect(lost).toEqual(["Annealing: 1.png"]);
    expect(held.has("Steel/Annealing/note.md")).toBe(true);
  });
  it("tries again when the connection drops, and stops rather than leave a file out unsaid", async () => {
    failing.set("me/iris.csv", { times: 2, statusCode: "500" });
    expect((await take()).held.get("data/iris.csv")).toBe("a,b");
    failing.set("me/iris.csv", { times: 9, statusCode: "400" });
    await expect(take()).rejects.toThrow("no");
  });
});
