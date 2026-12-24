// Syntax colours for code (static-code.tsx; the Android and Windows editors have the same). The colours
// are the site's CSS variables, so they follow light and dark.
import { tags as t, type Tag } from "@lezer/highlight";

interface CodeToken {
  tag: Tag | readonly Tag[];
  color?: string;
  fontStyle?: "italic";
  fontWeight?: string;
}

export const CODE_TOKENS: readonly CodeToken[] = [
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: "var(--hl-keyword)", fontWeight: "700" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--hl-string)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--hl-number)" },
  { tag: [t.comment, t.lineComment, t.blockComment], color: "var(--hl-comment)", fontStyle: "italic" },
  { tag: [t.className, t.typeName, t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: "var(--hl-type)" },
  { tag: [t.operator, t.punctuation, t.bracket], color: "var(--muted)" },
  { tag: t.heading, fontWeight: "600" },
];
