import { Logo, TextLink } from "../ui";
import { SiteFooter } from "./site-footer";
import { OpenFromHash, ReadingTools } from "./reading-links";

// The reading pages (Free plan, Guide, Security, Privacy, Terms), laid out as the best docs and
// policies are: the answer first ("In short"), then the whole text open under clear headings, each
// linkable (# beside it), and on a wide screen a contents column that follows the reader. Each
// thing is said once: no folded text, no gist repeating the paragraph under it, no decorative icons.

/** A heading's address on its page: its words in lower case, joined by hyphens (/guide#the-referee). */
export function slug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** A reading page: title, one-line answer, then its sections. `updated` only on the policies (Privacy, Terms, Security). */
export function LegalPage({ title, updated, lead, path, children }: { title: string; updated?: string; lead?: React.ReactNode; /** This page's address, marked in the footer. */ path?: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[680px] px-5">
      <header className="flex h-16 items-center justify-between">
        <Logo />
        {/* The same way around as the front page: the examples, the guide, sign in. */}
        <nav aria-label="Site" className="flex items-center gap-5">
          <TextLink href="/examples">Examples</TextLink>
          {path !== "/guide" && <TextLink href="/guide" className="max-sm:hidden">Guide</TextLink>}
          <TextLink href="/login" strong>Sign in</TextLink>
        </nav>
      </header>
      <OpenFromHash />
      <main>
        <h1 className="mt-6 text-[40px] font-normal leading-tight tracking-[-0.02em]">{title}</h1>
        {lead && <p className="mt-4 text-[17px] leading-relaxed text-fg/90">{lead}</p>}
        {updated && <p className="mt-3 text-xs text-faint">Updated {updated}</p>}
        <ReadingTools />
        <div className="reading mt-12 space-y-14">{children}</div>
      </main>
      <div className="mt-20">
        <SiteFooter current={path} />
      </div>
    </div>
  );
}

/** "In short": the page's key facts, each a bold value and what it means, before any heading. */
export function Glance({ items }: { items: readonly { value: string; label: string }[] }) {
  return (
    <section aria-label="In short" className="border-l-2 border-line pl-5">
      <h2 className="eyebrow">In short</h2>
      <ul className="mt-2 space-y-1.5 text-[15px] leading-relaxed text-fg/90">
        {items.map((it) => (
          <li key={it.label}>
            <strong className="font-medium text-fg">{it.value}</strong> {it.label}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The limits as a table: what, how much, and how it refills. */
export function LimitsTable({ rows }: { rows: readonly { what: string; limit: string; refills: string }[] }) {
  return (
    <section aria-label="Limits">
      <div>
        <table className="w-full border-collapse text-left text-[14px]">
          <thead>
            <tr className="border-b border-line text-xs text-faint">
              <th scope="col" className="py-2 pr-4 font-normal">What</th>
              <th scope="col" className="py-2 pr-4 font-normal">Free</th>
              <th scope="col" className="py-2 font-normal max-sm:hidden">Refills</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.what} className="border-b border-line/70 align-top">
                <th scope="row" className="py-2.5 pr-4 font-normal text-fg">{r.what}</th>
                <td className="py-2.5 pr-4 font-medium tabular-nums text-fg">
                  {r.limit}
                  {r.refills !== "—" && <span className="block text-[13px] font-normal text-muted sm:hidden">Refills: {r.refills}</span>}
                </td>
                <td className="py-2.5 text-muted max-sm:hidden">{r.refills}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** A heading with its own address: # beside it on hover links to it. */
function Heading({ level, title }: { level: 2 | 3; title: string }) {
  const id = slug(title);
  const Tag = level === 2 ? "h2" : "h3";
  return (
    <Tag id={id} className={`group relative scroll-mt-6 ${level === 2 ? "font-display text-[26px] font-normal leading-tight tracking-[-0.01em]" : "text-[17px] font-medium leading-snug text-fg"}`}>
      <a href={`#${id}`} aria-label={`Link to ${title}`} className="absolute -left-5 top-0 hidden text-faint no-underline opacity-0 transition-opacity hover:text-fg group-hover:opacity-100 focus-visible:opacity-100 sm:block">
        #
      </a>
      {title}
    </Tag>
  );
}

/** A section of the page under its heading. */
export function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-9">
      {title && <Heading level={2} title={title} />}
      {children}
    </section>
  );
}

/** One topic, open: its heading and the whole text. */
export function Topic({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <article data-topic className="space-y-3">
      <Heading level={3} title={title} />
      <div className="space-y-3 text-[15px] leading-[1.7] text-fg/90 [&_a]:underline [&_a]:underline-offset-4 [&_code]:rounded [&_code]:bg-tint [&_code]:px-1 [&_code]:py-px [&_code]:text-[13px] [&_kbd]:rounded [&_kbd]:border [&_kbd]:border-line [&_kbd]:border-b-2 [&_kbd]:bg-tint [&_kbd]:px-1.5 [&_kbd]:py-px [&_kbd]:font-mono [&_kbd]:text-[12.5px] [&_li]:mt-1.5 [&_ul]:list-disc [&_ul]:pl-5">{children}</div>
    </article>
  );
}
