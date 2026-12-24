// "‹ Note": the way back from an inner page (a shared note's output) to its parent.
import Link from "next/link";
import { IconChevron } from "../ui";

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} aria-label={`Back to ${label}`} className="-ml-1.5 inline-flex min-h-12 min-w-11 shrink-0 items-center gap-1 rounded-md pl-0.5 pr-2 text-sm text-muted transition-colors hover:bg-tint/70 hover:text-fg">
      <IconChevron aria-hidden className="size-4 shrink-0 rotate-180" />
      <span className="truncate">{label}</span>
    </Link>
  );
}
