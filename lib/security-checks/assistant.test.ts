import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const askClaude = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai", () => ({ askClaude }));

import { askSecurityAssistant } from "./assistant";

const request = { actor: { organisationId: "org1", userId: "u1" }, requestedAt: new Date() };

describe("askSecurityAssistant (#security-checks, plan C3)", () => {
  afterEach(() => askClaude.mockReset());

  it("returns nothing when the AI call doesn't answer (no key, no allowance, a failure), so the chat asks plainly", async () => {
    askClaude.mockResolvedValue({ status: "not_configured" });
    expect(await askSecurityAssistant([{ role: "user", text: "I want to secure my site" }], "", request)).toBeNull();
    askClaude.mockResolvedValue({ status: "failed", usageId: "u", budget: {} });
    expect(await askSecurityAssistant([{ role: "user", text: "I want to secure my site" }], "", request)).toBeNull();
  });

  it("charges the call to the workspace and person who asked, and reads its reply and target", async () => {
    askClaude.mockResolvedValue({ status: "ok", value: { reply: " Checking it. ", target: " settle.ng " } });
    expect(await askSecurityAssistant([{ role: "user", text: "secure settle.ng" }], "", request)).toEqual({ reply: "Checking it.", target: "settle.ng" });
    expect(askClaude).toHaveBeenCalledWith(expect.objectContaining({ ...request, purpose: "security_assistant" }), expect.anything());
  });

  it("only answers when the client spoke last", async () => {
    expect(await askSecurityAssistant([{ role: "assistant", text: "What do you want to secure?" }], "", request)).toBeNull();
    expect(await askSecurityAssistant([], "", request)).toBeNull();
    expect(askClaude).not.toHaveBeenCalled();
  });
});
