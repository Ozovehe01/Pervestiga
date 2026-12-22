// A small stand-in for the database client: tables as arrays, the few filters and writes the
// Assistant's server driver uses, and Storage as a map. For tests only.
type Row = Record<string, unknown>;
export function fakeDb(tables: Record<string, Row[]>, defaults: Record<string, Row> = {}) {
  const files = new Map<string, Uint8Array>();
  const rpcs: { fn: string; args: unknown }[] = [];
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const tests: ((r: Row) => boolean)[] = [];
    let act: { kind: "select" } | { kind: "insert"; rows: Row[] } | { kind: "update"; patch: Row } | { kind: "delete" } = { kind: "select" };
    let one = false;
    let order: { by: string; up: boolean } | null = null;
    let max = Infinity;
    const run = () => {
      let hit: Row[];
      if (act.kind === "insert") rows.push(...(hit = act.rows.map((r) => structuredClone({ ...defaults[name], ...r }))));
      else {
        hit = rows.filter((r) => tests.every((t) => t(r)));
        if (act.kind === "update") for (const r of hit) Object.assign(r, structuredClone(act.patch));
        if (act.kind === "delete") for (const r of hit) rows.splice(rows.indexOf(r), 1);
      }
      if (order) hit = [...hit].sort((a, b) => (String(a[order!.by]) < String(b[order!.by]) ? -1 : 1) * (order!.up ? 1 : -1));
      hit = structuredClone(hit.slice(0, max));
      return one ? { data: hit[0] ?? null, error: null } : { data: hit, error: null };
    };
    const q = {
      select: () => q,
      insert: (r: Row | Row[]) => ((act = { kind: "insert", rows: [r].flat() }), q),
      update: (patch: Row) => ((act = { kind: "update", patch }), q),
      delete: () => ((act = { kind: "delete" }), q),
      eq: (k: string, v: unknown) => (tests.push((r) => r[k] === v), q),
      neq: (k: string, v: unknown) => (tests.push((r) => r[k] !== v), q),
      is: (k: string, v: unknown) => (tests.push((r) => (r[k] ?? null) === v), q),
      match: (m: Row) => (tests.push((r) => Object.entries(m).every(([k, v]) => r[k] === v)), q),
      order: (by: string, o?: { ascending?: boolean }) => ((order ??= { by, up: o?.ascending !== false }), q),
      limit: (n: number) => ((max = n), q),
      maybeSingle: () => ((one = true), q),
      single: () => ((one = true), q),
      then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, no),
    };
    return q;
  };
  return {
    from,
    rpc: async (fn: string, args: unknown) => (rpcs.push({ fn, args }), { data: null, error: null }),
    storage: {
      from: () => ({
        upload: async (path: string, data: Uint8Array) => (files.set(path, data), { data: {}, error: null }),
        remove: async (paths: string[]) => (paths.forEach((p) => files.delete(p)), { data: [], error: null }),
        list: async () => ({ data: [], error: null }),
      }),
    },
    tables,
    files,
    rpcs,
  };
}
