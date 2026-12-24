// A page that says one thing or asks one thing (sign in, a missing page, a link that doesn't open): the
// title where every page has it, and the rest from the fifth column on, as on the reading pages.
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

/** A page's title, the same on each. */
export const PAGE_TITLE = "mighty pt-8 text-[min(11.5vw,48px)] leading-[0.98] lg:pt-14 lg:text-[clamp(52px,4.9vw,72px)]";
/** The two columns under it. */
export const PAGE_COLUMNS = "grid pt-6 lg:grid-cols-12 lg:gap-x-6 lg:pt-14";
/** The line that answers first. */
export const PAGE_LEAD = "max-w-[40rem] text-[18px] leading-[1.55] text-fg lg:text-[21px] lg:leading-normal";

export function Page({ title, lead, path, children }: { title: string; lead?: React.ReactNode; path?: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader path={path} />
      <main id="main" className="wrap flex-1 pb-24">
        <h1 className={PAGE_TITLE}>{title}</h1>
        <div className={PAGE_COLUMNS}>
          <div className="lg:col-span-8 lg:col-start-5">
            {lead && <p className={PAGE_LEAD}>{lead}</p>}
            <div className="mt-8">{children}</div>
          </div>
        </div>
      </main>
      <SiteFooter current={path} />
    </div>
  );
}
