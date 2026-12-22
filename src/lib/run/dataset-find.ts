// The Assistant's find_datasets over the app's /api/data/search: from the page, or from the server
// when it goes on after the page is left. Pure: `send` is the caller's way to the app.
import { said } from "../lab/routes";

export type SourceId = "hf" | "zenodo" | "openml" | "dataverse" | "figshare";
/** The platforms, as the user reads them (same order and names as lib/server/data-sources.ts). */
export const SOURCE_NAMES: Record<SourceId, string> = { hf: "Hugging Face", zenodo: "Zenodo", openml: "OpenML", dataverse: "Harvard Dataverse", figshare: "figshare" };
export type FoundDataset = { source: SourceId; id: string; title: string; detail: string; page: string };
export type FoundFile = { name: string; size: number; url: string };

/** Words search every platform; "source:id" (as the search lists it) gives that dataset's files. */
export async function findDatasets(
  query: string,
  send: (path: string) => Promise<Response>,
): Promise<{ kind: "datasets"; results: { ref: string; title: string; source: string; detail: string }[]; missed: string[] } | { kind: "files"; ref: string; files: FoundFile[] }> {
  const get = async <T>(params: string) => said<T>(await send(`/api/data/search?${params}`), "Couldn’t reach the data platforms. Check your connection.");
  const q = query.trim();
  const ref = q.match(/^(hf|zenodo|openml|dataverse|figshare):(.+)$/);
  if (ref) return { kind: "files", ref: q, files: (await get<{ files: FoundFile[] }>(`source=${ref[1]}&id=${encodeURIComponent(ref[2]!.trim())}`)).files };
  const { results, missed } = await get<{ results: FoundDataset[]; missed: SourceId[] }>(`q=${encodeURIComponent(q)}`);
  return { kind: "datasets", results: results.map((d) => ({ ref: `${d.source}:${d.id}`, title: d.title, source: SOURCE_NAMES[d.source], detail: d.detail })), missed: missed.map((m) => SOURCE_NAMES[m]) };
}
