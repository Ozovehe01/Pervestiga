// A note on the phone alone isn't in the account: the app sends its memory with each step and keeps what it becomes.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { agentRequest } from "@/lib/ai/agent";
import { MEMORY_INTRO, MEMORY_MAX_CHARS } from "@/lib/ai/memory";
import { STANDARDS_HEAD } from "@/lib/ai/referee";
import { memoryWithStandards } from "@/lib/server/memory";

const base = { request: "x", language: "python", title: "", note: "", steps: [] };

describe("a note on the phone alone", () => {
  it("the memory comes with the request, empty at first; the apps before it send nothing", () => {
    expect(agentRequest.parse({ ...base, keeps: {} }).keeps).toEqual({});
    expect(agentRequest.parse({ ...base, keeps: { memory: "- Use seed 7" } }).keeps).toEqual({ memory: "- Use seed 7" });
    expect(agentRequest.parse(base).keeps).toBeUndefined();
  });

  it("the Referee's standards join the memory, unless it would be too long", () => {
    const card = `${STANDARDS_HEAD}\n- Target here: 2`;
    expect(memoryWithStandards(null, card)).toContain(card);
    expect(memoryWithStandards(null, card)).toContain(MEMORY_INTRO.split("\n")[0]);
    expect(memoryWithStandards("x".repeat(MEMORY_MAX_CHARS), card)).toBeNull();
  });

  it("what a step changed goes back in the reply, and nothing is written in the account", () => {
    const route = readFileSync("src/app/api/agent/route.ts", "utf8");
    expect(route).toContain("{ ...out, memory: ctx.memory }");
    expect(route).toMatch(/if \(input\.keeps\) \{[\s\S]{0,300}\} else said = await updateMemory/);
  });
});
