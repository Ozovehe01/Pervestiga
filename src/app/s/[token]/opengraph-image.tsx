import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { APP_NAME } from "@/config/app";
import { OUTCOME_LABEL } from "@/lib/notes/outcome";
import { loadShared } from "@/lib/server/shared-note";
import { shareDescription } from "@/lib/share/share";
import { BRAND, NAME } from "@/lib/ui/brand";
import { displayTitle } from "@/lib/ui/format";

// The card a shared link shows in chats and feeds: the note's title, its first line, its outcome and
// who shared it, set as the page sets them. From the same cached read as the page; an inactive link gets a plain card.
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A note shared on Pervestiga";

export default async function Image({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await loadShared(token).catch(() => null);
  // A note shared with invited people shows nothing of itself to a preview (it has no sign-in).
  const page = found?.kind === "note" ? found.page : null;
  const title = page ? displayTitle(page.note.note.title) : found?.kind === "restricted" ? "A note shared with specific people" : "This link isn’t active";
  const line = page ? shareDescription(page.note.note.notes, 140) : "";
  const outcome = page?.note.note.outcome ? OUTCOME_LABEL[page.note.note.outcome] : null;
  const by = page?.note.author ? `@${page.note.author}` : null;
  const name = `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${NAME.width} ${NAME.height}"><path d="${NAME.path}" fill="${BRAND.frost}"/></svg>`).toString("base64")}`;
  const [wide, text] = await Promise.all([
    // next.config.ts takes them along (outputFileTracingIncludes).
    readFile(join(process.cwd(), "src/app/fonts/archivo-wide.ttf")),
    readFile(join(process.cwd(), "src/app/fonts/archivo-text.ttf")),
  ]);
  const facts = [by && `Shared by ${by}`, outcome].filter(Boolean).join("  ·  ");
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: BRAND.iron, color: BRAND.frost, padding: 72, fontFamily: "text" }}>
        <img src={name} width={(34 * NAME.width) / 100} height={(34 * NAME.height) / 100} alt="" />
        <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
          <div style={{ fontFamily: "wide", fontSize: title.length > 50 ? 56 : 76, lineHeight: 1, letterSpacing: "-0.035em", display: "flex" }}>{title.length > 90 ? `${title.slice(0, 89)}…` : title}</div>
          {line && <div style={{ fontSize: 30, lineHeight: 1.4, color: "#a4aeb4", display: "flex" }}>{line}</div>}
        </div>
        <div style={{ display: "flex", borderTop: "2px solid #20272b", paddingTop: 28, fontSize: 28 }}>{facts || "A lab notebook on your own device"}</div>
      </div>
    ),
    { ...size, fonts: [{ name: "wide", data: wide, style: "normal" }, { name: "text", data: text, style: "normal" }] },
  );
}
