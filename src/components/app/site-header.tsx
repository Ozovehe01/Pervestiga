import { Logo, TextLink } from "../ui";
import { cn } from "@/lib/ui/format";

/** The top of every page of the site: the name, the guide, the downloads. The same place on each, so moving between them moves nothing. */
export function SiteHeader({ path, right, className }: { /** This page's address: it isn't linked to itself. */ path?: string; /** In place of the links. */ right?: React.ReactNode; className?: string }) {
  return (
    <>
      <a href="#main" className="struck sr-only z-50 [--face:var(--fg)] focus-visible:not-sr-only focus-visible:fixed focus-visible:left-4 focus-visible:top-3 focus-visible:px-4 focus-visible:py-3 focus-visible:text-sm focus-visible:text-bg">
        Skip to the text
      </a>
      <header className={cn("wrap flex h-16 items-center justify-between gap-4 lg:h-[72px]", className)}>
        <Logo />
        {right ?? (
          <nav aria-label="Site" className="flex items-center gap-4 sm:gap-6">
            <TextLink href="/guide" aria-current={path === "/guide" ? "page" : undefined} strong={path === "/guide"}>Guide</TextLink>
            {/* On a phone there is room for two: this one is in the footer there. */}
            <TextLink href="/pricing" aria-current={path === "/pricing" ? "page" : undefined} strong={path === "/pricing"} className="max-sm:hidden">Pricing</TextLink>
            <TextLink href="/#download" strong>Download</TextLink>
          </nav>
        )}
      </header>
    </>
  );
}
