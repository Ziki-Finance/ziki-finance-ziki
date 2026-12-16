import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const askOpenRouter = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai", () => ({ askOpenRouter }));

import {
  JEV_DEFAULT_MODEL,
  JEV_PATH,
  askJev,
  jevModel,
  readJevResponse,
  reviewOutcome,
  type JevAnswer,
  type JevIdeaState,
} from "@/lib/jev";

/**
 * #jev-review: the Jev client (lib/jev.ts). Its call goes through lib/ai.ts, stood in for here: the stand-in hands
 * Jev's reader the response and answers as lib/ai.ts would. A failure of any kind comes back as `ok: false`, and only
 * a confident `auto_approve` makes an idea live.
 */

const state: JevIdeaState = {
  title: "Let people sort the Ideas list by last update",
  summary: "Sorting by last update would show what moved recently.",
  description: "Add a Last update sort to the Ideas list.",
  category: "Feature",
  track: "product",
  workspace: "Demo",
  project: "Ziki web",
  submittedBy: "human",
};

const usage = { input_tokens: 528, output_tokens: 47, cost: 0.000022176 };

function answerBody(choice: string, confidence: number, probabilities: Record<string, number> = { [choice]: confidence }) {
  return { model: "typesafe/jev-1.14-20261014", answers: { review_level: { type: "choice", choice, probabilities, confidence } }, usage };
}

type Read = (status: number, body: unknown) => { value: unknown };

/** lib/ai.ts answering with this HTTP status and body: failed on an HTTP error or nothing usable, else ok. */
function respond(status: number, body: unknown) {
  askOpenRouter.mockImplementation(async (_request: unknown, input: { read: Read }) => {
    const answer = input.read(status, body);
    if (status >= 300 || answer.value === null) return { status: "failed", usageId: "use-1", budget: {} };
    return { status: "ok", value: answer.value, usageId: "use-1", costMicroUsd: 22, budget: {} };
  });
}

const request = { actor: { organisationId: "org-1", userId: "u-1" }, purpose: "idea_review", where: "ticket-review.jev", requestedAt: new Date() };

afterEach(() => {
  vi.unstubAllEnvs();
  askOpenRouter.mockReset();
});

describe("askJev", () => {
  it.each(["auto_approve", "human_review", "escalated_review"] as const)("reads a %s answer, with its probabilities, confidence and usage", async (choice) => {
    respond(200, answerBody(choice, 0.91));
    expect(await askJev(state, request)).toEqual({
      status: "answered",
      usageId: "use-1",
      costMicroUsd: 22,
      answer: {
        ok: true,
        model: "typesafe/jev-1.14-20261014",
        choice,
        probabilities: { [choice]: 0.91 },
        confidence: 0.91,
        category: null,
        usage: { inputTokens: 528, outputTokens: 47, reportedCostUsd: 0.000022176 },
      },
    });
  });

  it("reads why a person should look at it (#1708), and ignores a reason it doesn't know", () => {
    const body = (choice: unknown) => ({ answers: { review_level: { type: "choice", choice: "human_review", confidence: 0.9 }, review_category: { type: "choice", choice } } });
    expect(readJevResponse(body("design_change"), "m")).toMatchObject({ ok: true, category: "design_change" });
    expect(readJevResponse(body("vibes"), "m")).toMatchObject({ ok: true, category: null });
  });

  it("asks one choice question about the saved ticket, on the decisions endpoint, charged to whoever filed it", async () => {
    respond(200, answerBody("auto_approve", 0.96));
    await askJev(state, request);
    const [sentRequest, input] = askOpenRouter.mock.calls[0];
    expect(sentRequest).toMatchObject({ ...request, model: JEV_DEFAULT_MODEL });
    expect(sentRequest.worstCase.outputTokens).toBeGreaterThan(0);
    expect(input.path).toBe(JEV_PATH);
    const sent = input.body.json;
    expect(sent.model).toBe("typesafe/jev-1.14");
    expect(sent.state).toEqual(state);
    expect(sent.questions.review_level.type).toBe("choice");
    expect(Object.keys(sent.questions.review_level.criteria)).toEqual(["auto_approve", "human_review", "escalated_review"]);
    expect(Object.keys(sent.questions.review_category.criteria)).toEqual(["design_change", "new_feature", "security", "billing", "data_loss", "unclear", "abuse", "other"]);
  });

  it("uses the probability of its choice when Jev gives no confidence", () => {
    const body = { answers: { review_level: { type: "choice", choice: "auto_approve", probabilities: { auto_approve: 0.8, human_review: 0.2 } } } };
    expect(readJevResponse(body, "m")).toMatchObject({ ok: true, confidence: 0.8, usage: null });
  });

  it("treats a refusal as a failure, still keeping what the call used", async () => {
    respond(200, { answers: { review_level: { type: "refusal" } }, usage });
    expect(await askJev(state, request)).toEqual({
      status: "answered",
      usageId: "use-1",
      costMicroUsd: 0,
      answer: { ok: false, model: JEV_DEFAULT_MODEL, reason: "refusal", usage: { inputTokens: 528, outputTokens: 47, reportedCostUsd: 0.000022176 } },
    });
  });

  it("treats an HTTP error as a failure, with its status", async () => {
    respond(503, { error: { message: "overloaded" } });
    expect((await askJev(state, request))).toMatchObject({ status: "answered", answer: { ok: false, reason: "http_error", status: 503, usage: null } });
  });

  it("treats no response, a malformed answer and an unknown choice as failures", async () => {
    askOpenRouter.mockResolvedValue({ status: "failed", usageId: "use-1", budget: {} });
    expect(await askJev(state, request)).toMatchObject({ status: "answered", answer: { ok: false, reason: "network_error" } });
    respond(200, { hello: "world" });
    expect(await askJev(state, request)).toMatchObject({ answer: { ok: false, reason: "invalid_response" } });
    respond(200, { answers: {} });
    expect(await askJev(state, request)).toMatchObject({ answer: { ok: false, reason: "missing_answer" } });
    respond(200, answerBody("ship_it", 0.99));
    expect(await askJev(state, request)).toMatchObject({ answer: { ok: false, reason: "invalid_response" } });
  });

  it.each(["not_configured", "stale", "budget_exhausted"] as const)("says why no call was made (%s)", async (status) => {
    askOpenRouter.mockResolvedValue({ status, budget: {} });
    expect(await askJev(state, request)).toEqual({ status });
  });

  it("calls the model JEV_MODEL names, else Jev 1.14", () => {
    vi.stubEnv("JEV_MODEL", "");
    expect(jevModel()).toBe("typesafe/jev-1.14");
    vi.stubEnv("JEV_MODEL", "typesafe/jev-2");
    expect(jevModel()).toBe("typesafe/jev-2");
  });
});

describe("reviewOutcome", () => {
  const ok = (choice: "auto_approve" | "human_review" | "escalated_review", confidence: number | null): JevAnswer => ({
    ok: true, model: "m", choice, probabilities: {}, confidence, category: null, usage: null,
  });

  it("makes an idea live only on a confident auto_approve", () => {
    expect(reviewOutcome(ok("auto_approve", 0.96))).toEqual({ level: "auto_approve", reason: null });
    expect(reviewOutcome(ok("auto_approve", 0.7))).toEqual({ level: "auto_approve", reason: null });
  });

  it("holds a low-confidence approval for human review", () => {
    expect(reviewOutcome(ok("auto_approve", 0.69))).toEqual({ level: "human_review", reason: "low_confidence" });
    expect(reviewOutcome(ok("auto_approve", null))).toEqual({ level: "human_review", reason: "low_confidence" });
  });

  it("keeps human and escalated review as Jev chose them", () => {
    expect(reviewOutcome(ok("human_review", 0.9))).toEqual({ level: "human_review", reason: null });
    expect(reviewOutcome(ok("escalated_review", 1))).toEqual({ level: "escalated_review", reason: null });
  });

  it("fails closed: any failure is human review", () => {
    for (const reason of ["http_error", "network_error", "invalid_response", "refusal", "missing_answer"] as const) {
      expect(reviewOutcome({ ok: false, model: "m", reason, usage: null })).toEqual({ level: "human_review", reason });
    }
  });
});
