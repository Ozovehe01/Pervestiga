// Pure: reads an `Authorization: Bearer <token>` header. Native clients (the
// Android app) send the user's Supabase access token this way instead of cookies.

/** The token from an Authorization header, or null when it isn't a well-formed Bearer header. */
export function bearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]+)\s*$/i.exec(header ?? "");
  return m?.[1] ?? null;
}

/** When a token runs out (ms since 1970), read from the token itself; null when it doesn't say. Not a check that it is valid. */
export function tokenExpiry(token: string): number | null {
  try {
    const { exp } = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: unknown };
    return typeof exp === "number" && Number.isFinite(exp) ? exp * 1000 : null;
  } catch {
    return null;
  }
}
