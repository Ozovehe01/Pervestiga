"use client";
// The Assistant's find_papers in the browser: one search across open paper indexes (/api/papers/search).
import type { PaperFind } from "@/lib/ai/agent";

export async function findPapers(query: string, since?: number): Promise<PaperFind> {
  const res = await fetch(`/api/papers/search?q=${encodeURIComponent(query)}${since ? `&since=${since}` : ""}`, { cache: "no-store" });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Couldn’t reach the paper indexes. Check your connection.");
  }
  return res.json() as Promise<PaperFind>;
}
