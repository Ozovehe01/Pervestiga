// What is said when the cloud's machines can't be started or asked. The provider's own words stay in the server's log.
import type { NextResponse } from "next/server";
import { errorFacts, upstreamFailure } from "@/lib/ui/user-message";
import { apiError, jsonError } from "./session";

/** Our account with the provider has reached what it may spend: trying again doesn't help until that is raised. */
export const CLOUD_FULL = "Pervestiga’s cloud isn’t available right now. Everything on your device still works.";

export function cloudFull(e: unknown): boolean {
  return e instanceof Error && /exceeded its (?:spend|budget|billing)[a-z ]*limit|spend limit/i.test(e.message);
}

/** [plain]: any other failure is told as the server's, not worked out from the error. */
export function cloudFailure(e: unknown, plain = true): NextResponse {
  if (cloudFull(e)) return jsonError(503, CLOUD_FULL);
  if (plain) return apiError("server", 502, "run_server");
  const f = upstreamFailure(errorFacts(e));
  return apiError(f.kind, f.status, "run_server", f.retryAfter);
}
