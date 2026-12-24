// The app's icons: one family, drawn on a 20-unit grid with a 1.6 stroke and square ends, in the
// text colour. Decorative by default (the words beside them carry the meaning); pass a `title`
// when an icon stands alone.
import { cn } from "@/lib/ui/format";

type IconProps = { className?: string; title?: string };

function Icon({ className, title, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="square"
      strokeLinejoin="miter"
      className={cn("size-[18px] shrink-0", className)}
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
    >
      {title && <title>{title}</title>}
      {children}
    </svg>
  );
}

const make = (paths: React.ReactNode) =>
  function NamedIcon(p: IconProps) {
    return <Icon {...p}>{paths}</Icon>;
  };

export const IconCopy = make(<><rect x="7" y="7" width="9" height="9" rx="1.5" /><path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7" /></>);
export const IconDownload = make(<><path d="M10 4v9M6.5 9.5 10 13l3.5-3.5" /><path d="M4 13.5v1A1.5 1.5 0 0 0 5.5 16h9a1.5 1.5 0 0 0 1.5-1.5v-1" /></>);
export const IconCheck = make(<path d="m4.75 10.5 3.25 3.25 7.25-7.5" />);
export const IconChevron = make(<path d="m8 5 5 5-5 5" />);
export const IconMic = make(<><rect x="7.5" y="3" width="5" height="9" rx="2.5" /><path d="M5 9.5a5 5 0 0 0 10 0M10 14.5V17" /></>);
// Topic icons for the reading pages' folders (one per subject, same grid and stroke).
