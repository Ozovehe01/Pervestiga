// The Status line the agent reads at each step: where it stands and what it has left.
import { describe, expect, it } from "vitest";
import { statusLine } from "@/lib/server/agent-status";
import { agentRules } from "@/lib/ai/agent";

describe("the agent's status line", () => {
  it("says the step and what's left of the day's AI requests and GPU runs", () => {
    expect(statusLine({ ai_own_24h: 30, server_runs_24h: 3 }, 2)).toBe("Status: step 2 of at most 40 for this request; 70 of the user's AI requests left today (each step uses one); 17 of 20 GPU runs left today (an hour of GPU limit counts one).");
  });
  it("counts a larger allowance, never below zero, and says only the step without counts", () => {
    expect(statusLine({ ai_own_24h: 100, ai_extra_per_day: 137, server_runs_24h: 12 }, 1)).toMatch(/37 of the user's AI requests left today.*8 of 20 GPU runs left/);
    expect(statusLine(null, 5)).toBe("Status: step 5 of at most 40 for this request.");
  });
  it("is explained in the rules, with the self-reflection on failures", () => {
    const rules = agentRules("python");
    expect(rules).toMatch(/results end with a Status line/);
    expect(rules).toMatch(/When a run fails, first say in one line what caused it/);
  });
});

describe("fixes build on what holds up", () => {
  it("the rules and the Referee's feedback say to keep finished work and load it from /lab", async () => {
    const { agentRules } = await import("@/lib/ai/agent");
    const { refereeFeedback } = await import("@/lib/ai/referee");
    expect(agentRules("python")).toMatch(/Build on what holds up, never start over/);
    const fb = refereeFeedback({ score: 70, accepted: false, problems: ["x"], next: ["y"] } as never, 1);
    expect(fb).toMatch(/building on what already holds up/);
    expect(fb).toMatch(/rerun an earlier cell \(a training run above all\) only when its own result is what's wrong/);
  });
});
