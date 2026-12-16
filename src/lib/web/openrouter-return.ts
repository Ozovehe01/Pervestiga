// Connect OpenRouter from inside the app and come back to exactly where you were. Before the page
// leaves for OpenRouter’s sign-in, the place (path, query and #hash) and the request that needed GLM 5.3
// are kept in this tab's sessionStorage; the callback sends the browser back to that path with
// ?or=<result>, and the page that opens there takes them back (takeOpenRouterReturn): the
// Assistant reopens and sends the request again, so the work goes on by itself.

const KEY = "pv-openrouter-return";
/** A return older than this is stale (the sign-in itself expires after 30 minutes). */
const MAX_AGE_MS = 30 * 60 * 1000;

/** What each ?or= result means, said once the user is back. */
export const OPENROUTER_RESULT: Record<string, string> = {
  connected: "OpenRouter connected. GLM 5.3 is ready to use, and steps in automatically if your credits run out or Claude is down.",
  cancelled: "Nothing was connected.",
  failed: "Couldn’t finish connecting OpenRouter. Try again.",
  expired: "That sign-in took too long or finished in another browser. Tap Connect again in this browser.",
  unavailable: "Connecting isn’t available right now. Try again later.",
};

interface Kept {
  path: string;
  hash: string;
  scrollY: number;
  noteId?: string;
  request?: string;
  at: number;
}

/** Where the callback returns: this page's path and query, without an earlier ?or=. */
function here(): string {
  const url = new URL(window.location.href);
  url.searchParams.delete("or");
  return url.pathname + url.search;
}

/** Leaves for OpenRouter's sign-in, remembering this place and (in the Assistant) the request to send again. */
export function connectOpenRouter(opts: { noteId?: string; request?: string } = {}): void {
  const path = here();
  try {
    const kept: Kept = { path, hash: window.location.hash, scrollY: Math.round(window.scrollY), noteId: opts.noteId, request: opts.request, at: Date.now() };
    sessionStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Storage blocked: the callback still returns to this page, only the request isn't sent again.
  }
  window.location.assign(`/api/openrouter/connect?next=${encodeURIComponent(path)}`);
}

/**
 * Back from OpenRouter on this page: the result and, when it was kept for this note, the request to
 * send again. The ?or= is taken off the address either way, and the kept place is forgotten, so a
 * reload doesn't send it twice. Null when this page load isn't a return.
 */
export function takeOpenRouterReturn(noteId?: string): { result: string; message: string; request?: string; scrollY?: number } | null {
  const url = new URL(window.location.href);
  const result = url.searchParams.get("or");
  if (!result) return null;
  url.searchParams.delete("or");
  let kept: Kept | null = null;
  try {
    kept = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Kept | null;
    sessionStorage.removeItem(KEY);
  } catch {
    kept = null;
  }
  const fresh = kept && Date.now() - kept.at < MAX_AGE_MS && kept.path === url.pathname + url.search ? kept : null;
  window.history.replaceState(window.history.state, "", url.pathname + url.search + (fresh?.hash || url.hash));
  const request = fresh && fresh.noteId === noteId && typeof fresh.request === "string" && fresh.request.trim() ? fresh.request : undefined;
  return { result, message: OPENROUTER_RESULT[result] ?? OPENROUTER_RESULT.failed ?? "", request, scrollY: fresh?.scrollY };
}
