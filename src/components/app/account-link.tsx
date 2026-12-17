"use client";
// The account, top right on a phone's main pages: the user's initial, opening Settings (desktop has
// the sidebar's account card instead).
import { createContext, useContext } from "react";
import Link from "next/link";

export const UsernameContext = createContext("");

export function AccountLink() {
  const username = useContext(UsernameContext);
  return (
    <Link href="/settings" aria-label="Settings and usage" className="shell-hide -mr-1 flex min-h-11 items-center gap-2 rounded-full pl-3 pr-1.5 text-sm text-muted transition-colors hover:bg-tint/70 hover:text-fg">
      <span aria-hidden>Settings</span>
      <span aria-hidden className="flex size-8 items-center justify-center rounded-full border border-line bg-raise font-display text-[15px] text-fg">{(username || "?").slice(0, 1).toUpperCase()}</span>
    </Link>
  );
}
