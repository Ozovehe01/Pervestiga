// GET /api/github/installed — back from GitHub's page where the repositories are picked (the GitHub App's
// "Setup URL"). A connect on its way ends here; repositories changed later need nothing more, so the page only
// says so. What GitHub adds to the address isn't trusted or needed.
import { NextResponse } from "next/server";
import { connecting } from "@/lib/server/github-connect";
import { isSealed, open } from "@/lib/server/secret-box";

export const runtime = "nodejs";

export function GET(request: Request) {
  const { kept, app, end } = connecting(request);
  if (app) {
    const grant = isSealed(kept.grant) ? open(kept.grant) : null;
    return end(grant ? { value: grant } : { error: "expired" });
  }
  if (kept.next) return end({ value: "" });
  return new NextResponse("Done. Go back to Pervestiga: it can open the repositories you picked.", { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}
