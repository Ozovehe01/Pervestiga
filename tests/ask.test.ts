import { describe, expect, it } from "vitest";
import { askBlock, askIn, pickText, readAsk, withoutAsk } from "@/lib/ai/ask";
import { readNativeReply } from "@/lib/ai/agent";
import { proposalReply, PROPOSAL_ASK } from "@/lib/ai/proposal";

const ask = {
  question: "Which target should the model predict?",
  options: [
    { label: "Systolic only (Recommended)", description: "One model, the standard benchmark target" },
    { label: "Systolic and diastolic", description: "Two heads, about twice the training time" },
  ],
};
const finish = (args: unknown) => readNativeReply("python", "", [{ id: "t1", function: { name: "finish", arguments: JSON.stringify(args) } }]);

describe("the Assistant's question for the user", () => {
  it("keeps the model's own question and options, and reads them back", () => {
    const r = finish({ answer: "The data has both pressures.", ask });
    expect(r.finished).toBe(true);
    expect(askIn(r.message)).toEqual(ask);
    expect(withoutAsk(r.message)).toBe("The data has both pressures.");
  });
  it("leaves an answer without a usable question as it is", () => {
    expect(askIn(finish({ answer: "Done." }).message)).toBeNull();
    expect(askIn(finish({ answer: "Done.", ask: { question: "Go?", options: [{ label: "Yes", description: "" }] } }).message)).toBeNull();
    expect(readAsk({ question: "Pick one?", options: [{ label: "A", description: "" }, { label: "a", description: "" }] })).toBeNull();
  });
  it("sends the picked label without the recommended mark", () => {
    expect(pickText(ask.options[0]!)).toBe("Systolic only");
  });
  it("a proposal with its own question ends with it, not with the plain go", () => {
    const p = proposalReply(`Plan text.\n\n${askBlock(ask)}`, undefined);
    expect(askIn(p.message)).toEqual(ask);
    expect(p.message).not.toContain(PROPOSAL_ASK);
    expect(proposalReply("Plan text.", undefined).message).toContain(PROPOSAL_ASK);
  });
});
