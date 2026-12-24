"use client";
// How the app says something went wrong (or needs attention) in place: a line down the left edge, as a
// cell's says how it went, the message in plain words (lib/ui/user-message.ts), and the next step as buttons (Try again,
// Sign in, Dismiss). Announced to screen readers: errors at once, information politely.
import { cn } from "@/lib/ui/format";

export type NoticeAction = { label: string; onClick: () => void; primary?: boolean };

export function Notice({
  children,
  tone = "error",
  actions = [],
  onDismiss,
  compact,
  className,
}: {
  children: React.ReactNode;
  tone?: "error" | "info";
  actions?: readonly NoticeAction[];
  onDismiss?: () => void;
  /** One line inside a row, with a mark in place of the edge, for tight places such as a note's settings rows. */
  compact?: boolean;
  className?: string;
}) {
  const role = tone === "error" ? "alert" : "status";
  if (compact)
    return (
      <span role={role} className={cn("inline-flex items-center gap-1.5 text-sm text-fg", className)}>
        <Mark tone={tone} />
        {children}
      </span>
    );
  return (
    <div
      role={role}
      className={cn(
        "border-l-[3px] py-1 pl-4 text-sm leading-relaxed text-fg",
        tone === "error" ? "border-fail" : "border-faint",
        className,
      )}
    >
      <div className="min-w-0">
        <div className="break-words">{children}</div>
        {(actions.length > 0 || onDismiss) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4">
            {actions.map((a) => (
              <button
                key={a.label}
                type="button"
                onClick={a.onClick}
                className={cn(
                  "-mx-1.5 min-h-10 rounded-md px-1.5 text-sm underline-offset-4 transition-colors hover:bg-tint hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg/40",
                  a.primary !== false ? "font-medium text-fg" : "text-muted",
                )}
              >
                {a.label}
              </button>
            ))}
            {onDismiss && (
              <button type="button" onClick={onDismiss} className="-mx-1.5 min-h-10 rounded-md px-1.5 text-sm text-muted transition-colors hover:bg-tint hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg/40">
                Dismiss
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Mark({ tone }: { tone: "error" | "info" }) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className={cn("size-4 shrink-0", tone === "error" ? "text-fail" : "text-muted")} fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M6.9 2.5h6.2l4.4 4.4v6.2l-4.4 4.4H6.9l-4.4-4.4V6.9Z" />
      <path d={tone === "error" ? "M10 6v5M10 13v1.7" : "M10 9v5M10 5.3V7"} />
    </svg>
  );
}
