// The app's /api/lab routes, as the Assistant's model tools call them (lib/ai/agent.ts ModelLab).
// `send` is the caller's way to the app: the page's fetch, or the server's as the user. Each throws
// with the route's own words for the user.
import type { ModelLab } from "@/lib/ai/agent";
import type { FoundModel, LabEntry } from "./models";

export type Send = (path: string, init?: { method?: "GET" | "POST" | "DELETE"; body?: string }) => Promise<Response>;

/** A route's JSON; its own words thrown when it refused, or `otherwise`. */
export async function said<T>(res: Response, otherwise = "That didn’t work. Try again."): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(typeof data.error === "string" && data.error ? data.error : otherwise);
  return data;
}

export function modelLabOf(send: Send): ModelLab {
  const get = async <T>(url: string) => said<T>(await send(url));
  const post = async <T>(url: string, body: unknown) => said<T>(await send(url, { method: "POST", body: JSON.stringify(body) }));
  return {
    find: async (query, task) => (await get<{ models: FoundModel[] }>(`/api/lab/models?${new URLSearchParams({ q: query, ...(task ? { task } : {}) })}`)).models,
    list: async () => (await get<{ entries: LabEntry[] }>("/api/lab")).entries,
    get: (repo) => post<{ path: string; bytes: number }>("/api/lab/get", { repo }),
    try: (e, prompt) => post<{ reply: string | null; error: string | null }>("/api/lab/try", { path: e.path, kind: e.kind, base: e.base || undefined, prompt }),
    download: async (e) => (await post<{ url: string }>("/api/lab/download", { path: e.path, kind: e.kind })).url,
    push: (e, repo, isPrivate) => post<{ repo: string; url: string }>("/api/lab/push", { path: e.path, kind: e.kind, base: e.base || undefined, generates: e.generates, repo, private: isPrivate }),
  };
}
