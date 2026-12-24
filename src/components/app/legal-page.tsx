import { Children, isValidElement, type ReactNode } from "react";
import { ReadingContents, OpenFromHash, type Part } from "./reading-links";
import { PAGE_COLUMNS, PAGE_LEAD, PAGE_TITLE } from "./page-frame";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

// The reading pages (Android, Windows, Guide, Pricing, Security, Privacy, Terms, Account): the
// title, one line that answers, then the whole text open under headings that can be linked to. They keep
// the front page's columns: what a thing is at the left, what is said of it from the fifth column on. The
// contents stand at the left and follow the reader; on a phone they fold under the first line.

/** A heading's address on its page: its words in lower case, joined by hyphens (/guide#the-referee). */
export function slug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** What the page has, from its own sections and topics. */
function contents(children: ReactNode): Part[] {
  const topics = (inside: ReactNode) => Children.toArray(inside).flatMap((c) => (isValidElement<{ title: string }>(c) && c.type === Topic ? [{ id: slug(c.props.title), title: c.props.title }] : []));
  return Children.toArray(children).flatMap((c): Part[] => {
    if (!isValidElement<{ title?: string; children?: ReactNode }>(c) || c.type !== Section) return [];
    const inside = topics(c.props.children);
    return c.props.title ? [{ id: slug(c.props.title), title: c.props.title, topics: inside }] : inside.map((t) => ({ ...t, topics: [] }));
  });
}

/** A reading page: title, one-line answer, then its sections. `updated` only on the policies (Privacy, Terms, Security). */
export function LegalPage({ title, updated, lead, path, children }: { title: string; updated?: string; lead?: ReactNode; /** This page's address, marked in the footer. */ path?: string; children: ReactNode }) {
  const parts = contents(children);
  return (
    <>
      <SiteHeader path={path} />
      <OpenFromHash />
      <main id="main" className="wrap pb-24 lg:pb-36">
        <h1 className={PAGE_TITLE}>{title}</h1>
        <div className={PAGE_COLUMNS}>
          <div className="max-lg:order-2 lg:col-span-4">{parts.flatMap((p) => [p, ...p.topics]).length > 2 && <ReadingContents parts={parts} fold={parts.flatMap((p) => [p, ...p.topics]).length > 12} />}</div>
          <div className="contents lg:col-span-8 lg:block">
            <div className="max-lg:order-1">
              {lead && <p className={PAGE_LEAD}>{lead}</p>}
              {updated && <p className="mt-3 text-[13px] text-muted">Updated {updated}</p>}
            </div>
            <div className="reading mt-10 space-y-14 max-lg:order-3 lg:mt-14 lg:space-y-20">{children}</div>
          </div>
        </div>
      </main>
      <SiteFooter current={path} />
    </>
  );
}

/** "In short": the page's key facts, a word or two each and what they mean, before any heading. */
export function Glance({ items }: { items: readonly { value: string; label: string }[] }) {
  return (
    <section aria-label="In short">
      <dl className="border-b border-line">
        {items.map((it) => (
          <div key={it.label} className="grid gap-x-6 border-t border-line py-3.5 text-[16px] leading-relaxed sm:grid-cols-[10rem_1fr]">
            <dt className="font-semibold">{it.value}</dt>
            <dd className="text-muted">{it.label}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The limits as a table: what, how much, and when it resets. */
export function LimitsTable({ rows }: { rows: readonly { what: string; limit: string; resets: string }[] }) {
  const head = "pb-3 pr-6 text-[13px] font-medium text-muted";
  return (
    <section aria-label="Limits">
      <table className="w-full border-collapse text-left text-[15px] leading-normal">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={head}>What</th>
            <th scope="col" className={head}>Free</th>
            <th scope="col" className={`${head} max-sm:hidden`}>Resets</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.what} className="border-b border-line align-top">
              <th scope="row" className="py-3.5 pr-6 font-normal text-muted sm:w-[46%]">{r.what}</th>
              <td className="py-3.5 pr-6 font-semibold tabular-nums">
                {r.limit}
                {r.resets !== "—" && <span className="block text-[13px] font-normal text-muted sm:hidden">Resets: {r.resets}</span>}
              </td>
              <td className="whitespace-nowrap py-3.5 text-muted max-sm:hidden">{r.resets}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** A heading with its own address: # beside it, when it is pointed at, links to it. */
function Heading({ level, title }: { level: 2 | 3; title: string }) {
  const id = slug(title);
  const Tag = level === 2 ? "h2" : "h3";
  return (
    <Tag id={id} className={`group relative scroll-mt-8 ${level === 2 ? "mighty text-[28px] leading-[1.05] lg:text-[34px]" : "text-[19px] font-semibold leading-snug tracking-[-0.01em]"}`}>
      <a href={`#${id}`} aria-label={`Link to ${title}`} className="absolute -left-6 top-0 hidden w-6 text-faint opacity-0 transition-opacity hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 sm:block">
        #
      </a>
      {title}
    </Tag>
  );
}

const TEXT = "max-w-[42rem] space-y-3.5 text-[16px] leading-[1.65] text-muted [&_a:not(.struck)]:link [&_code]:bg-tint [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.875em] [&_code]:text-fg [&_kbd]:border [&_kbd]:border-line [&_kbd]:bg-tint [&_kbd]:px-1.5 [&_kbd]:py-0.5 [&_kbd]:font-mono [&_kbd]:text-[13px] [&_kbd]:text-fg [&_li]:mt-2 [&_strong]:font-semibold [&_strong]:text-fg [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:marker:text-faint";

/** What to do, in order: a numbered list whose numbers are set as the page's titles are, on the page's own lines. */
export function Steps({ children }: { children: ReactNode }) {
  return (
    <ol className="border-b border-line">
      {Children.toArray(children).map((step, i) => (
        <li key={i} className="grid grid-cols-[2.75rem_1fr] items-baseline border-t border-line py-4 sm:grid-cols-[4rem_1fr]">
          <span aria-hidden className="mighty text-[28px] leading-none text-fg">{i + 1}</span>
          <div>{step}</div>
        </li>
      ))}
    </ol>
  );
}

/** Keys and what they do. */
export function Keys({ rows }: { rows: readonly { keys: string; does: string }[] }) {
  return (
    <table className="w-full border-collapse border-b border-line text-left">
      <thead className="sr-only"><tr><th scope="col">Keys</th><th scope="col">What they do</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.keys} className="border-t border-line align-baseline">
            <th scope="row" className="w-[10.5rem] whitespace-nowrap py-3 pr-6 font-normal"><kbd>{r.keys}</kbd></th>
            <td className="py-3">{r.does}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A section of the page under its heading. */
export function Section({ title, children }: { title?: string; children: ReactNode }) {
  const inside = Children.toArray(children);
  const topics = inside.some((c) => isValidElement(c) && c.type === Topic);
  return (
    <section aria-label={title} className="space-y-10">
      {title && <Heading level={2} title={title} />}
      {topics ? children : <div className={TEXT}>{children}</div>}
    </section>
  );
}

/** One topic, open: its heading and the whole text. */
export function Topic({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="space-y-3">
      <Heading level={3} title={title} />
      <div className={TEXT}>{children}</div>
    </article>
  );
}
