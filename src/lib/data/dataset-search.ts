"use client";
// Find datasets: one search across public data platforms (/api/data/search; Hugging Face, Zenodo,
// OpenML, Harvard Dataverse, figshare; no sign-in), a dataset's files, and adding a file to the Data
// library through its add-by-address.
import { addDatasetFromUrl } from "./datasets";
import { findDatasets, type FoundDataset, type FoundFile, type SourceId } from "../run/dataset-find";

export { SOURCE_NAMES, type FoundDataset, type FoundFile, type SourceId } from "../run/dataset-find";

async function get<T>(params: string): Promise<T> {
  const res = await fetch(`/api/data/search?${params}`, { cache: "no-store" });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Couldn’t reach the data platforms. Check your connection.");
  }
  return res.json() as Promise<T>;
}

export const searchDatasets = (q: string, sources?: readonly SourceId[]) =>
  get<{ results: FoundDataset[]; missed: SourceId[] }>(`q=${encodeURIComponent(q)}${sources?.length ? `&sources=${sources.join(",")}` : ""}`);
export const datasetFiles = (source: SourceId, id: string) => get<{ files: FoundFile[] }>(`source=${source}&id=${encodeURIComponent(id)}`).then((r) => r.files);

/** Adds one of a dataset's files to the Data library under its own file name. */
export const addFoundFile = (f: FoundFile) => addDatasetFromUrl(f.url, f.name.split("/").pop());

/** The Assistant's find_datasets, with the page's own fetch (../run/dataset-find.ts). */
export const findDatasetsForAgent = (query: string) => findDatasets(query, (url) => fetch(url, { cache: "no-store" }));
