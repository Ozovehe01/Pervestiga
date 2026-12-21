// find_papers: the indexes' answers as they really look (shapes checked live 2026-12-21), merged without the network.
import { describe, expect, it } from "vitest";
import { AGENT_TOOLS, agentRequest, makeCall, parseAgentReply, readNativeReply, toolsFor, type AgentNote } from "@/lib/ai/agent";
import { papersText, searchPapers } from "@/lib/server/papers";

const OPENALEX = { results: [
  { id: "https://openalex.org/W1", title: "Attention Is All You Need", publication_year: 2017, cited_by_count: 150000, doi: "https://doi.org/10.48550/arXiv.1706.03762", is_retracted: false, authorships: ["Vaswani, Ashish", "Noam Shazeer", "Niki Parmar", "Jakob Uszkoreit"].map((n) => ({ author: { display_name: n } })), primary_location: { source: { display_name: "NeurIPS" } }, abstract_inverted_index: { attention: [1, 3], The: [0], needs: [2] } },
  { id: "https://openalex.org/W2", title: "Attention cures <i>everything</i> &amp; more", publication_year: 2020, cited_by_count: 3, doi: null, is_retracted: true, authorships: [], primary_location: null, abstract_inverted_index: null },
] };
const ARXIV = `<?xml version="1.0"?><feed><title>q</title><entry><id>http://arxiv.org/abs/1706.03762v7</id><title>Attention Is All
  You Need</title><published>2017-06-12T17:57:34Z</published><summary>The dominant sequence models.</summary><author><name>Ashish Vaswani</name></author></entry>
<entry><id>http://arxiv.org/abs/2401.00001v1</id><title>Attention, again</title><published>2024-01-01T00:00:00Z</published><summary>S &lt; T</summary><author><name>A B</name></author><author><name>C D</name></author></entry></feed>`;
const EPMC = { resultList: { result: [
  { id: "9", source: "MED", title: "Attention in needed care.", pubYear: "2022", authorList: { author: [{ firstName: "Wencai", lastName: "Jiang" }] }, doi: "10.1/X", abstractText: "<h4>Background</h4>Attention needed.", citedByCount: 0, journalInfo: { journal: { title: "Care" } }, pubTypeList: { pubType: ["Journal Article"] } },
  { id: "10", source: "MED", title: "Lung ultrasound in the ICU", pubYear: "2026", abstractText: "A survey." },
] } };
const asked: string[] = [];
const get = async (url: string) => {
  asked.push(url);
  if (url.includes("openalex")) return JSON.stringify(OPENALEX);
  return url.includes("arxiv") ? ARXIV : JSON.stringify(EPMC);
};

describe("paper search", () => {
  it("lists a paper two indexes know once and first, and leaves out ones that only mention the words", async () => {
    const { papers, missed } = await searchPapers(get, "attention need");
    expect(missed).toEqual([]);
    expect(papers.map((p) => p.title)).toEqual(["Attention Is All You Need", "Attention in needed care", "Attention cures everything & more", "Attention, again"]);
    expect(papers[0]).toMatchObject({ link: "https://arxiv.org/abs/1706.03762", cited: 150000, venue: "NeurIPS", abstract: "The attention needs attention", year: 2017 });
    expect(papers[3]!.abstract).toBe("S < T");
  });

  it("gives a reference per paper, says which were retracted, and which index didn't answer", async () => {
    const r = papersText("attention", await searchPapers(async (u) => (u.includes("ebi.ac.uk") ? Promise.reject(new Error("503")) : get(u)), "attention"));
    expect(r.count).toBe(3);
    expect(r.lines).toEqual([
      "Ashish Vaswani et al. (2017). Attention Is All You Need. NeurIPS. https://arxiv.org/abs/1706.03762",
      "RETRACTED: Unknown authors (2020). Attention cures everything & more. https://openalex.org/W2",
      "A B and C D (2024). Attention, again. arXiv. https://arxiv.org/abs/2401.00001",
    ]);
    expect(r.result).toMatch(/Europe PMC didn't answer this time[\s\S]*Cited 150000 times/);
  });

  it("asks for a year on, and sends words only", async () => {
    asked.length = 0;
    await searchPapers(get, 'x" OR (y) & z=1', 2024);
    expect(asked).toHaveLength(3);
    expect(decodeURIComponent(asked[1]!)).toContain("all:x AND all:OR AND all:y AND all:z AND all:1 AND submittedDate:[202401010000 TO");
    expect(asked[0]).toContain("from_publication_date:2024-01-01");
    expect(decodeURIComponent(asked[2]!)).toContain("FIRST_PDATE:[2024-01-01");
  });

  it("never fails when none answer", async () => {
    const r = papersText("x", await searchPapers(async () => Promise.reject(new Error("down")), "x"));
    expect(r).toMatchObject({ count: 0, lines: [] });
    expect(r.result).toContain("web_search");
  });
});

describe("find_papers", () => {
  const base = { request: "r", language: "python", title: "", note: "", steps: [] };
  const note = (papers?: AgentNote["papers"]) => ({ read: async () => ({ title: "", body: "", cells: [] }), papers }) as unknown as AgentNote;
  const undo = () => ({ added: [], changed: [], note: [] });

  it("is offered only to an app that can make it", () => {
    expect(toolsFor(agentRequest.parse(base))).toHaveLength(AGENT_TOOLS.length);
    expect(toolsFor(agentRequest.parse({ ...base, papers: true })).at(-1)!.function.name).toBe("find_papers");
  });

  it("is read from both kinds of reply; a year that isn't one is left out", () => {
    expect(parseAgentReply("python", JSON.stringify({ message: "", calls: [{ tool: "find_papers", query: "ppg", since: "soon" }] })).calls).toEqual([{ tool: "find_papers", query: "ppg" }]);
    expect(readNativeReply("python", "", [{ id: "a", function: { name: "find_papers", arguments: '{"query":"ppg","since":2024}' } }] as Parameters<typeof readNativeReply>[2]).calls).toEqual([{ tool: "find_papers", query: "ppg", since: 2024 }]);
  });

  it("gives the agent the abstracts and the user the references", async () => {
    const r = await makeCall({ tool: "find_papers", query: "ppg", since: 2024 }, note(async (q, since) => ({ count: 1, result: `full ${q} ${since}`, lines: ["A (2024). T. https://x.org"] })), undo());
    expect(r.result).toBe("full ppg 2024");
    expect(r.action).toEqual({ text: 'Found 1 paper on "ppg"', tone: "plain", detail: { kind: "text", text: "- A (2024). T. https://x.org" } });
  });

  it("says so when it can't", async () => {
    expect((await makeCall({ tool: "find_papers", query: "x" }, note(), undo())).action.tone).toBe("fail");
    expect((await makeCall({ tool: "find_papers", query: "x" }, note(() => Promise.reject(new Error("No connection."))), undo())).result).toContain("No connection. Use web_search instead.");
  });
});
