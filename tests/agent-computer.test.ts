// The Assistant in the app on the user's own computer: what it is offered and told there, and that nothing
// changes for the apps before it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AGENT_TOOLS, agentMessages, agentRequest, agentRules, LIBRARIES, rulesFor, toolsFor } from "@/lib/ai/agent";
import { computerMemory } from "@/lib/ai/agent-computer";

const on = { system: "Windows", shell: "Windows PowerShell 5.1" };
const base = { request: "x", language: "python", title: "", note: "", steps: [] };
const names = (i: Parameters<typeof toolsFor>[0]) => toolsFor(i).map((t) => t.function.name);

describe("on the user's computer", () => {
  it("offers the note's tools and the computer's own, and none that belong to the Data library or the lab", () => {
    const all = names({ computer: on, cellNotes: true, papers: true, phoneMachine: true, typing: true });
    expect(all).toEqual(expect.arrayContaining(["add_cell", "run_cell", "shell", "shell_type", "read_file", "write_file", "edit_file", "save_data", "find_datasets", "ask_referee", "set_plan", "finish", "write_cell_note", "find_papers"]));
    for (const gone of ["try_code", "list_data", "delete_data", "list_models", "get_model", "try_model", "push_model", "update_memory", "save_to_github", "connect_folder"]) expect(all).not.toContain(gone);
    expect(new Set(all).size).toBe(all.length);
    const shell = toolsFor({ computer: on }).find((t) => t.function.name === "shell")!.function;
    expect(shell.description).toContain("Windows PowerShell 5.1");
    expect(shell.parameters.required).toEqual(["command", "about"]);
  });

  it.each(Object.keys(LIBRARIES))("the rules for %s never speak of a tool it doesn't have, or of a place the note isn't", (language) => {
    const rules = [rulesFor({ language, computer: on, cellNotes: true }), computerMemory(null), JSON.stringify(toolsFor({ computer: on, cellNotes: true }))].join("\n");
    for (const gone of ["try_code", "list_data", "update_memory", "list_models", "push_model", "try_model", "save_to_github", "Data library", "this phone", "memory\" sub-note", "/lab/work"]) expect(rules).not.toContain(gone);
    expect(rules).toContain("PowerShell");
    expect(rules).toContain("AGENTS.md");
  });

  it("says no to bash habits only where the shell isn't bash", () => {
    expect(rulesFor({ language: "python", computer: on })).toContain("not bash");
    expect(rulesFor({ language: "python", computer: { system: "Linux", shell: "bash" } })).not.toContain("PowerShell");
  });

  it("the note's memory is its AGENTS.md, as the app sent it", () => {
    expect(computerMemory("# Mine\n- Use seed 7")).toContain("<memory>\n# Mine\n- Use seed 7\n</memory>");
    const route = readFileSync("src/app/api/agent/route.ts", "utf8");
    expect(route).toContain("input.computer ? computerMemory(memory) : memorySection(memory)");
    expect(route).toContain("{ ...out, standards: ctx.standards }");
  });

  it("is read from the request, and the first message says it", () => {
    const asked = agentRequest.parse({ ...base, computer: { ...on, memory: "x" } });
    expect(asked.computer).toEqual({ ...on, memory: "x" });
    expect(agentMessages(asked)[0]!.content).toContain("the user's own Windows computer");
  });

  it("nothing changes for the apps before it", () => {
    expect(names({})).toEqual(AGENT_TOOLS.map((t) => t.function.name));
    expect(rulesFor({ language: "python" })).toBe(agentRules("python"));
    expect(agentRules("python")).toContain("list_data first");
  });
});
