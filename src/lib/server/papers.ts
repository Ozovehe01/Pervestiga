// Server-side only: paper search for the Assistant (find_papers, /api/papers/search). Three open indexes
// asked at once, none with a key or a sign-in: OpenAlex (every field, citation counts, retractions),
// arXiv (preprints) and Europe PMC (medicine and biology). The same paper found twice is listed once.
// An index that's slow or down is left out of that search and named. Checked live 2026-12-21.
// The text the Assistant reads is written here, so the web and the Android app give it the same.

export type PaperSource = "OpenAlex" | "arXiv" | "Europe PMC";
export type Paper = {
  title: string;
  authors: string[];
  year: number | null;
  venue: string;
  /** Lower case, without https://doi.org/; "" when it has none. */
  doi: string;
  link: string;
  /** null when the index doesn't count citations (arXiv). */
  cited: number | null;
  retracted: boolean;
  abstract: string;
};
export type PaperSearch = { count: number; result: string; lines: string[] };

/** The page's text; throws on a non-2xx answer. */
type Get = (url: string) => Promise<string>;

export function textGetter(timeoutMs = 9_000, fetcher: typeof fetch = (u, i) => globalThis.fetch(u, i)): Get {
  return async (url) => {
    const res = await fetcher(url, { headers: { "user-agent": "Pervestiga-Papers/1.0" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`${new URL(url).hostname} ${res.status}`);
    return res.text();
  };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const clean = (t: unknown) =>
  String(t ?? "")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|([a-z]+));/gi, (all, d?: string, h?: string, n?: string) => (n ? (ENTITIES[n.toLowerCase()] ?? all) : String.fromCodePoint(d ? Math.min(Number(d), 0x10ffff) : parseInt(h!, 16))))
    .replace(/\s+/g, " ")
    .trim();
const bareDoi = (d: unknown) => clean(d).toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
const words = (q: string) => q.normalize("NFKC").split(/[^\p{L}\p{N}.-]+/u).map((w) => w.replace(/^[.-]+|[.-]+$/g, "")).filter(Boolean).slice(0, 12);
/** An arXiv paper opens on arXiv, whichever index named it. */
const linkOf = (doi: string) => (doi.startsWith("10.48550/arxiv.") ? `https://arxiv.org/abs/${doi.slice(15)}` : `https://doi.org/${doi}`);
/** "Zheng, Boyang" → "Boyang Zheng". */
const nameOf = (n: string) => clean(n).replace(/^([^,]+), ([^,]+)$/, "$2 $1");

// ------------------------------------------------------------------ each index

/** OpenAlex keeps an abstract as each word's places. */
function fromPlaces(places: Record<string, number[]> | null | undefined): string {
  const out: string[] = [];
  for (const [w, at] of Object.entries(places ?? {})) for (const i of at) if (i < 1_000) out[i] = w;
  return clean(out.filter(Boolean).join(" "));
}

type OpenAlexWork = {
  title?: string | null; publication_year?: number; cited_by_count?: number; doi?: string | null; is_retracted?: boolean; id?: string;
  authorships?: { author?: { display_name?: string } }[];
  primary_location?: { landing_page_url?: string | null; source?: { display_name?: string } | null } | null;
  abstract_inverted_index?: Record<string, number[]> | null;
};

async function openAlex(get: Get, q: string, n: number, since: number | null): Promise<Paper[]> {
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(words(q).join(" "))}&per-page=${n}${since ? `&filter=from_publication_date:${since}-01-01` : ""}&select=id,title,publication_year,cited_by_count,doi,is_retracted,authorships,primary_location,abstract_inverted_index`;
  const r = JSON.parse(await get(url)) as { results?: OpenAlexWork[] };
  return (r.results ?? []).map((w) => {
    const doi = bareDoi(w.doi);
    return {
      title: clean(w.title), authors: (w.authorships ?? []).map((a) => nameOf(a.author?.display_name ?? "")).filter(Boolean), year: w.publication_year ?? null,
      venue: clean(w.primary_location?.source?.display_name), doi, link: doi ? linkOf(doi) : (w.primary_location?.landing_page_url ?? w.id ?? ""),
      cited: w.cited_by_count ?? null, retracted: !!w.is_retracted, abstract: fromPlaces(w.abstract_inverted_index),
    };
  });
}

async function arxiv(get: Get, q: string, n: number, since: number | null): Promise<Paper[]> {
  const terms = words(q).map((w) => `all:${w}`).join(" AND ");
  if (!terms) return [];
  const xml = await get(`https://export.arxiv.org/api/query?search_query=${encodeURIComponent(terms + (since ? ` AND submittedDate:[${since}01010000 TO 299901010000]` : ""))}&max_results=${n}&sortBy=relevance`);
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const one = (tag: string) => clean(e!.match(new RegExp(`<${tag}(?: [^>]*)?>([\\s\\S]*?)</${tag}>`))?.[1]);
    const id = one("id").match(/arxiv\.org\/abs\/(.+?)(v\d+)?$/)?.[1] ?? "";
    return {
      title: one("title"), authors: [...e!.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => clean(m[1])), year: Number(one("published").slice(0, 4)) || null,
      venue: one("arxiv:journal_ref") || "arXiv", doi: bareDoi(one("arxiv:doi")) || (id ? `10.48550/arxiv.${id.toLowerCase()}` : ""), link: id ? `https://arxiv.org/abs/${id}` : "",
      cited: null, retracted: false, abstract: one("summary"),
    };
  });
}

type EpmcWork = {
  id?: string; source?: string; title?: string; doi?: string; pubYear?: string; authorList?: { author?: { firstName?: string; lastName?: string; fullName?: string; collectiveName?: string }[] }; abstractText?: string; citedByCount?: number;
  journalInfo?: { journal?: { title?: string } }; pubTypeList?: { pubType?: string[] };
};

async function europePmc(get: Get, q: string, n: number, since: number | null): Promise<Paper[]> {
  const query = words(q).join(" ") + (since ? ` AND FIRST_PDATE:[${since}-01-01 TO 2999-01-01]` : "");
  const r = JSON.parse(await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&resultType=core&pageSize=${n * 2}`)) as { resultList?: { result?: EpmcWork[] } };
  // It looks through whole papers, so one that only mentions the words somewhere is left out.
  const about = words(q.toLowerCase()).filter((w) => w.length > 3);
  const has = (w: EpmcWork) => ((t) => about.every((x) => t.includes(x.replace(/s$/, ""))))(`${w.title} ${w.abstractText}`.toLowerCase());
  return (r.resultList?.result ?? []).filter(has).map((w) => {
    const doi = bareDoi(w.doi);
    return {
      title: clean(w.title).replace(/\.$/, ""), authors: (w.authorList?.author ?? []).map((a) => clean(a.lastName ? `${a.firstName ?? ""} ${a.lastName}` : (a.fullName ?? a.collectiveName))).filter(Boolean), year: Number(w.pubYear) || null,
      venue: clean(w.journalInfo?.journal?.title), doi, link: doi ? linkOf(doi) : `https://europepmc.org/article/${w.source}/${w.id}`,
      cited: w.citedByCount ?? null, retracted: (w.pubTypeList?.pubType ?? []).some((t) => /^retracted publication$/i.test(t)), abstract: clean(w.abstractText),
    };
  });
}

const INDEXES: [PaperSource, (get: Get, q: string, n: number, since: number | null) => Promise<Paper[]>][] = [["OpenAlex", openAlex], ["arXiv", arxiv], ["Europe PMC", europePmc]];

// ------------------------------------------------------------------ all at once

const titleKey = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Searches the indexes at once. A paper high in more than one list comes first (reciprocal ranks added up); one paper is listed once. */
export async function searchPapers(get: Get, q: string, since: number | null = null, n = 8): Promise<{ papers: Paper[]; missed: PaperSource[] }> {
  const settled = await Promise.allSettled(INDEXES.map(([, search]) => search(get, q, n, since)));
  const found: { p: Paper; score: number }[] = [];
  const seen = new Map<string, (typeof found)[number]>();
  settled.forEach((s) => {
    if (s.status !== "fulfilled") return;
    s.value.forEach((p, rank) => {
      if (!p.title || !/^https?:\/\//.test(p.link)) return;
      const keys = [p.doi && `doi:${p.doi}`, `t:${titleKey(p.title)}`].filter(Boolean) as string[];
      let hit = keys.map((k) => seen.get(k)).find(Boolean);
      if (hit) {
        const a = hit.p;
        hit.p = { ...a, venue: a.venue || p.venue, year: a.year ?? p.year, authors: a.authors.length ? a.authors : p.authors, abstract: a.abstract || p.abstract, cited: a.cited == null ? p.cited : Math.max(a.cited, p.cited ?? 0), retracted: a.retracted || p.retracted };
      } else found.push((hit = { p, score: 0 }));
      hit.score += 1 / (10 + rank);
      for (const k of keys) seen.set(k, hit);
    });
  });
  return { papers: found.sort((a, b) => b.score - a.score).slice(0, n).map((f) => f.p), missed: INDEXES.filter((_, i) => settled[i]!.status === "rejected").map(([name]) => name) };
}

const by = (a: string[]) => (a.length > 3 ? `${a[0]} et al.` : a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a.at(-1)}` : (a[0] ?? "Unknown authors"));
/** One paper as a reference list gives it. */
export const reference = (p: Paper) => `${by(p.authors)} (${p.year ?? "no date"}). ${p.title.slice(0, 300)}${/[.?!]$/.test(p.title) ? "" : "."}${p.venue ? ` ${p.venue.slice(0, 120)}.` : ""} ${p.link}`;

const ABSTRACT = 520;
const short = (t: string) => (t.length <= ABSTRACT ? t : `${t.slice(0, ABSTRACT).replace(/\s+\S*$/, "")}…`);

/** What the Assistant reads (every paper with its reference and abstract), and the lines the user sees. */
export function papersText(q: string, { papers, missed }: { papers: Paper[]; missed: PaperSource[] }): PaperSearch {
  const out = missed.length ? ` (${missed.join(", ")} didn't answer this time)` : "";
  if (missed.length === INDEXES.length) return { count: 0, result: "None of the paper indexes answered. Use web_search, or try again in a minute.", lines: [] };
  if (!papers.length) return { count: 0, result: `No papers found for "${q}"${out}. Try fewer or other words, or web_search.`, lines: [] };
  const lines = papers.map((p) => (p.retracted ? "RETRACTED: " : "") + reference(p));
  const full = papers.map((p, i) => `${i + 1}. ${lines[i]}${!p.cited ? "" : ` Cited ${p.cited} times.`}\n   ${p.abstract ? `Abstract: ${short(p.abstract)}` : "No abstract here: open the link before saying what it found."}`);
  return { count: papers.length, result: `Papers for "${q}"${out}. You have read only these abstracts; open a paper's link with web_fetch before giving a detail or a number the abstract doesn't state.\n${full.join("\n")}`, lines };
}
