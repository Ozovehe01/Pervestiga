"use client";
// Copy, on a read-only cell's header: the whole code, also what is folded away.
import { useEffect, useState } from "react";
import { copyText } from "@/lib/ui/copy";
import { IconCopy, TextButton } from "../ui";

export function CopyCode({ code, name }: { code: string; name: string }) {
  const [said, setSaid] = useState<"Copied" | "Couldn’t copy" | null>(null);
  useEffect(() => {
    if (!said) return;
    const t = window.setTimeout(() => setSaid(null), 2000);
    return () => window.clearTimeout(t);
  }, [said]);
  return (
    <TextButton onClick={async () => setSaid((await copyText(code)) ? "Copied" : "Couldn’t copy")} aria-label={`Copy the code of ${name}`} className="shrink-0 text-xs">
      <IconCopy className="size-4" />
      <span role="status">{said ?? "Copy"}</span>
    </TextButton>
  );
}
