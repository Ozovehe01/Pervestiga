"use client";
// The Referee in the Assistant's answer (lib/ai/referee.ts): the standard it researched, with its sources,
// and each review of the work. Set as part of the page, like a reviewer's letter: what it decided and
// why, in words, between two hairlines; the marks behind them open on a tap. The server sends them as
// plain lines (every app can show those); here they're read back and drawn. Presentational only.
import { REFEREE_PASS, RESULT_PASS, sourceLabel, withRefereeViews, type RefereeView } from "@/lib/ai/referee";
import { cn } from "@/lib/ui/format";
import { IconCheck, IconChevron, IconX } from "../ui";
import { Markdown } from "../ui/markdown";

/** Markdown with the Referee's lines drawn as reviews. */
export function WithReferee({ text }: { text: string }) {
  const pieces = withRefereeViews(text);
  if (pieces.length === 1 && pieces[0]!.kind === "markdown") return <Markdown>{text}</Markdown>;
  return (
    <div className="space-y-4">
      {pieces.map((p, i) => (p.kind === "markdown" ? <Markdown key={i}>{p.text}</Markdown> : <RefereeReview key={i} view={p} />))}
    </div>
  );
}

export function RefereeReview({ view }: { view: RefereeView }) {
  if (view.kind === "research") return <Standard view={view} />;
  if (view.kind === "grade") return <Review view={view} />;
  return <p className="text-sm text-muted">{view.text}</p>;
}

/** A part of the page of its own: a hairline above and below, no box. */
const SECTION = "space-y-2 border-y border-line py-3.5 [&+section]:mt-0 [&+section]:border-t-0";
const TITLE = "mighty text-[17px] leading-snug text-fg";

const URL_IN_TEXT = /\(?(https?:\/\/[^\s)]+[^\s).,;:])\)?/g;

/** The text without its links, and the links: shown as chips under it, not as long URLs in it. */
function splitSources(text: string): { text: string; sources: string[] } {
  const sources: string[] = [];
  const rest = text.replace(URL_IN_TEXT, (_m, u: string) => (sources.push(u), "")).replace(/\s+([.,;:])/g, "$1").replace(/\s{2,}/g, " ").trim();
  return { text: rest, sources: [...new Set(sources)] };
}

function Sources({ urls }: { urls: readonly string[] }) {
  if (!urls.length) return null;
  return (
    <ul aria-label="Sources" className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {urls.map((u) => (
        <li key={u} className="min-w-0 max-w-full">
          <a href={u} target="_blank" rel="noreferrer noopener" title={u} className="block max-w-[17rem] truncate py-1 text-muted underline decoration-faint underline-offset-[3px] transition-colors hover:text-fg">
            {sourceLabel(u)}
          </a>
        </li>
      ))}
    </ul>
  );
}

function Standard({ view }: { view: Extract<RefereeView, { kind: "research" }> }) {
  return (
    <section aria-label="The standard the Referee researched" className={SECTION}>
      <h3 className={TITLE}>The standard for this work</h3>
      {view.target && <p className="text-sm leading-relaxed text-fg">{view.target}</p>}
      <Sources urls={view.sources} />
      <p className="text-xs text-faint">
        Set by the Referee from {view.lookups} web {view.lookups === 1 ? "lookup" : "lookups"}
        {view.kept ? ", and kept in memory" : ""}.
      </p>
    </section>
  );
}

const STATE_LABEL = { accepted: "Accepted", "sent back": "Sent back", guiding: "Guiding it through", short: "Still short" } as const;

function Review({ view }: { view: Extract<RefereeView, { kind: "grade" }> }) {
  const accepted = view.state === "accepted";
  const said = splitSources(view.text);
  return (
    <section aria-label={`Referee review: ${STATE_LABEL[view.state].toLowerCase()}, ${view.score} out of 100`} className={SECTION}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <h3 className={TITLE}>Referee’s review</h3>
        {/* Colour on the mark only, as everywhere: the words stay readable text. */}
        <p className="inline-flex items-center gap-1.5 text-sm text-fg">
          {accepted ? <IconCheck className="size-3.5 text-ok" /> : view.state === "guiding" ? null : <IconX className="size-3.5 text-fail" />}
          {STATE_LABEL[view.state]}
        </p>
      </header>
      {said.text && (
        <div className="break-words text-sm leading-relaxed text-fg">
          <Markdown>{said.text}</Markdown>
        </div>
      )}
      <Sources urls={said.sources} />
      <Marks view={view} />
    </section>
  );
}

/** The marks behind the decision: one quiet line, opened to the parts. */
function Marks({ view }: { view: Extract<RefereeView, { kind: "grade" }> }) {
  const line = `Marked ${view.score} of 100. It passes at ${REFEREE_PASS}.`;
  if (!view.parts.length) return <p className="text-xs tabular-nums text-faint">{line}</p>;
  return (
    <details className="group text-xs tabular-nums">
      <summary className="-my-1 inline-flex cursor-pointer list-none items-center gap-1 py-2 text-faint transition-colors hover:text-fg [&::-webkit-details-marker]:hidden">
        {line}
        <IconChevron aria-hidden className="size-3.5 transition-transform group-open:rotate-90" />
      </summary>
      <dl className="mt-1 max-w-xs">
        {view.parts.map((p) => {
          const needs = p.name === "result" && p.got < RESULT_PASS;
          const low = needs || p.got < p.most * 0.6;
          return (
            <div key={p.name} className="flex items-baseline justify-between gap-4 border-t border-line py-1.5 first:border-t-0">
              <dt className="capitalize text-muted">{p.name}</dt>
              <dd className={cn(low ? "font-medium text-fg" : "text-muted")}>
                {p.got} of {p.most}
                {needs ? `, needs ${RESULT_PASS}` : ""}
              </dd>
            </div>
          );
        })}
      </dl>
    </details>
  );
}
