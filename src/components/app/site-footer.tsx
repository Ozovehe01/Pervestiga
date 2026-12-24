import Link from "next/link";
import { Logo } from "../ui";
import { cn } from "@/lib/ui/format";

/** The site's pages, as the footer of each lists them. */
export const SITE_PAGES = [
  { group: "Download", pages: [{ href: "/android", label: "Android" }, { href: "/windows", label: "Windows" }] },
  { group: "Resources", pages: [{ href: "/guide", label: "Guide" }, { href: "/pricing", label: "Pricing" }, { href: "/account", label: "Your account" }] },
  { group: "Legal", pages: [{ href: "/privacy", label: "Privacy" }, { href: "/terms", label: "Terms" }, { href: "/security", label: "Security" }] },
] as const;

/** The foot of every page of the site: the name, and every page. */
export function SiteFooter({ current }: { current?: string }) {
  return (
    <footer className="wrap">
      <div className="grid gap-x-6 gap-y-10 border-t border-line pb-14 pt-10 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <Logo />
        </div>
        <nav aria-label="Every page" className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:col-span-8">
          {SITE_PAGES.map((g) => (
            <div key={g.group}>
              <p className="eyebrow">{g.group}</p>
              <ul className="mt-1.5">
                {g.pages.map((p) => (
                  <li key={p.href}>
                    <Link
                      href={p.href}
                      prefetch={p.href === "/account" ? false : undefined}
                      aria-current={current === p.href ? "page" : undefined}
                      className={cn("-mx-1 inline-flex min-h-11 items-center px-1 text-[15px] transition-colors hover:text-fg", current === p.href ? "text-fg" : "text-muted")}
                    >
                      {p.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
    </footer>
  );
}
