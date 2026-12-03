import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the AWS SDK: capture each Converse request, return a canned reply.
const sent: Array<Record<string, unknown>> = [];
let reply: Record<string, unknown> = {};
/** Replies used first, in order, before falling back to `reply`. */
const queue: Array<Record<string, unknown>> = [];

vi.mock("@aws-sdk/client-bedrock-runtime", () => ({
  BedrockRuntimeClient: class {
    async send(command: { input: Record<string, unknown> }) {
      sent.push(command.input);
      return queue.shift() ?? reply;
    }
  },
  ConverseCommand: class {
    constructor(public input: Record<string, unknown>) {}
  },
}));

const { createNecromancer, SpecParseError } = await import("./necromancer.js");

const SPEC = {
  name: "DISCOUNT",
  description: "Order total with a 10% bulk discount",
  inputs: [{ name: "price", kind: "decimal", min: 0, max: 99999.99, scale: 2 }],
  outputs: [{ name: "TOTAL", description: "Order total", picClause: "Z(6)9.99" }],
  businessRules: [{ description: "10% off for 10 or more", cobolLines: [17, 18] }],
  numericEdgeCases: ["ROUNDED on the discount"],
};

function textReply(text: string, stopReason = "end_turn") {
  return { output: { message: { role: "assistant", content: [{ text }] } }, stopReason };
}

beforeEach(() => {
  sent.length = 0;
  queue.length = 0;
  delete process.env["BEDROCK_MODEL_ID"];
});

describe("writeSpec over the Bedrock Converse API", () => {
  it("sends a Converse request and parses the spec from the text reply", async () => {
    reply = textReply("```json\n" + JSON.stringify(SPEC) + "\n```");
    const spec = await createNecromancer().writeSpec("IDENTIFICATION DIVISION.");

    expect(spec).toEqual(SPEC);
    const input = sent[0]!;
    expect(input["modelId"]).toBe("us.amazon.nova-pro-v1:0");
    expect((input["system"] as Array<{ text: string }>)[0]!.text).toContain("COBOL");
    const messages = input["messages"] as Array<{ role: string; content: Array<{ text: string }> }>;
    expect(messages[0]!.role).toBe("user");
    expect(messages[0]!.content[0]!.text).toContain("IDENTIFICATION DIVISION.");
  });

  it("uses BEDROCK_MODEL_ID when it is set", async () => {
    process.env["BEDROCK_MODEL_ID"] = "global.amazon.nova-2-lite-v1:0";
    reply = textReply(JSON.stringify(SPEC));
    await createNecromancer().writeSpec("X");
    expect(sent[0]!["modelId"]).toBe("global.amazon.nova-2-lite-v1:0");
  });

  it("ignores reasoning blocks and reads only the text", async () => {
    reply = {
      output: { message: { content: [{ reasoningContent: { reasoningText: { text: "hmm" } } }, { text: JSON.stringify(SPEC) }] } },
      stopReason: "end_turn",
    };
    expect(await createNecromancer().writeSpec("X")).toEqual(SPEC);
  });

  it("reports a reply cut off at the token limit", async () => {
    reply = textReply('{"name": "DISC', "max_tokens");
    await expect(createNecromancer().writeSpec("X")).rejects.toBeInstanceOf(SpecParseError);
  });

  it("accepts a text input without min, max and scale", async () => {
    const spec = { ...SPEC, inputs: [{ name: "code", kind: "text", maxLength: 3 }, ...SPEC.inputs] };
    reply = textReply(JSON.stringify(spec));
    const parsed = await createNecromancer().writeSpec("X");
    expect(parsed.inputs[0]).toEqual({ name: "code", kind: "text", min: 0, max: 0, scale: 0, maxLength: 3 });
    expect(sent).toHaveLength(1);
  });

  it("retries with the validation error when a numeric input lacks its bounds", async () => {
    const bad = { ...SPEC, inputs: [{ name: "price", kind: "decimal" }] };
    queue.push(textReply(JSON.stringify(bad)));
    reply = textReply(JSON.stringify(SPEC));

    expect(await createNecromancer().writeSpec("X")).toEqual(SPEC);
    expect(sent).toHaveLength(2);
    const retry = sent[1]!["messages"] as Array<{ role: string; content: Array<{ text: string }> }>;
    expect(retry.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(retry[1]!.content[0]!.text).toBe(JSON.stringify(bad));
    expect(retry[2]!.content[0]!.text).toContain("Required for decimal inputs");
  });

  it("gives up after the corrected answer is still invalid", async () => {
    reply = textReply(JSON.stringify({ ...SPEC, inputs: [{ name: "price", kind: "integer" }] }));
    await expect(createNecromancer().writeSpec("X")).rejects.toBeInstanceOf(SpecParseError);
    expect(sent).toHaveLength(2);
  });
});
