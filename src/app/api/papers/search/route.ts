// GET /api/papers/search?q=words[&since=2024] — the Assistant's find_papers (lib/server/papers.ts:
// OpenAlex, arXiv and Europe PMC at once; no sign-in there, a signed-in user here).
//   → { count, result: the text the Assistant reads, lines: one reference per paper, for the user }
import { NextResponse } from "next/server";
import { papersText, searchPapers, textGetter } from "@/lib/server/papers";
import { apiError, jsonError, requireSession } from "@/lib/server/session";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  const params = new URL(request.url).searchParams;
  const q = params.get("q")?.trim() ?? "";
  const since = Number(params.get("since"));
  if (!q || q.length > 200) return jsonError(400, "Type what to search for.");
  try {
    const found = await searchPapers(textGetter(), q, Number.isInteger(since) && since >= 1800 && since <= 2100 ? since : null);
    return NextResponse.json(papersText(q, found), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("paper search failed", e);
    return apiError("server", 502);
  }
}
