import { afterEach, describe, expect, it, vi } from "vitest";
import {
  JEV_DEFAULT_MODEL,
  JEV_ENDPOINT,
  askJev,
  jevModel,
  openRouterKey,
  readJevResponse,
  reviewOutcome,
  type JevAnswer,
  type JevIdeaState,
} from "@/lib/jev";

/**
 * #jev-review: the Jev client (lib/jev.ts). Every call here goes to a stand-in for fetch; nothing reaches OpenRouter.
 * A failure of any kind comes back as `ok: false`, and only a confident `auto_approve` makes an idea live.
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

function respond(status: number, body: unknown) {
  return vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("askJev", () => {
  it.each(["auto_approve", "human_review", "escalated_review"] as const)("reads a %s answer, with its probabilities, confidence and usage", async (choice) => {
    const fetchImpl = respond(200, answerBody(choice, 0.91));
    const answer = await askJev(state, { apiKey: "test-key", fetchImpl });
    expect(answer).toEqual({
      ok: true,
      model: "typesafe/jev-1.14-20261014",
      choice,
      probabilities: { [choice]: 0.91 },
      confidence: 0.91,
      category: null,
      usage: { inputTokens: 528, outputTokens: 47, reportedCostUsd: 0.000022176 },
    });
  });

  it("reads why a person should look at it (#1708), and ignores a reason it doesn't know", () => {
    const body = (choice: unknown) => ({ answers: { review_level: { type: "choice", choice: "human_review", confidence: 0.9 }, review_category: { type: "choice", choice } } });
    expect(readJevResponse(body("design_change"), "m")).toMatchObject({ ok: true, category: "design_change" });
    expect(readJevResponse(body("vibes"), "m")).toMatchObject({ ok: true, category: null });
  });

  it("asks one choice question about the saved idea, on the decisions endpoint, with the key", async () => {
    const fetchImpl = respond(200, answerBody("auto_approve", 0.96));
    await askJev(state, { apiKey: "test-key", model: "typesafe/jev-1.14", fetchImpl });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(JEV_ENDPOINT);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    const sent = JSON.parse(String(init.body));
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
    const fetchImpl = respond(200, { answers: { review_level: { type: "refusal" } }, usage });
    expect(await askJev(state, { apiKey: "test-key", fetchImpl })).toEqual({
      ok: false,
      model: JEV_DEFAULT_MODEL,
      reason: "refusal",
      usage: { inputTokens: 528, outputTokens: 47, reportedCostUsd: 0.000022176 },
    });
  });

  it("treats an HTTP error as a failure, with its status", async () => {
    const fetchImpl = respond(503, { error: { message: "overloaded" } });
    expect(await askJev(state, { apiKey: "test-key", fetchImpl })).toMatchObject({ ok: false, reason: "http_error", status: 503, usage: null });
  });

  it("gives up after the timeout", async () => {
    const fetchImpl = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        }),
    );
    expect(await askJev(state, { apiKey: "test-key", fetchImpl, timeoutMs: 5 })).toMatchObject({ ok: false, reason: "timeout", usage: null });
  });

  it("treats a network failure, a malformed answer and an unknown choice as failures", async () => {
    const broken = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await askJev(state, { apiKey: "test-key", fetchImpl: broken })).toMatchObject({ ok: false, reason: "network_error" });
    expect(await askJev(state, { apiKey: "test-key", fetchImpl: respond(200, { hello: "world" }) })).toMatchObject({ ok: false, reason: "invalid_response" });
    expect(await askJev(state, { apiKey: "test-key", fetchImpl: respond(200, { answers: {} }) })).toMatchObject({ ok: false, reason: "missing_answer" });
    expect(await askJev(state, { apiKey: "test-key", fetchImpl: respond(200, answerBody("ship_it", 0.99)) })).toMatchObject({ ok: false, reason: "invalid_response" });
  });

  it("makes no call without a key", async () => {
    vi.stubEnv("OPEN_ROUTER_KEY", "");
    const fetchImpl = respond(200, answerBody("auto_approve", 0.99));
    expect(await askJev(state, { fetchImpl })).toMatchObject({ ok: false, reason: "no_api_key" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reads the key as OPEN_ROUTER_KEY, or as OpenRouter's own OPENROUTER_API_KEY", () => {
    vi.stubEnv("OPEN_ROUTER_KEY", "");
    vi.stubEnv("OPENROUTER_API_KEY", " sk-or-test ");
    expect(openRouterKey()).toBe("sk-or-test");
    vi.stubEnv("OPEN_ROUTER_KEY", "primary");
    expect(openRouterKey()).toBe("primary");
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
    expect(reviewOutcome(ok("auto_approve", 0.8), { minConfidence: 0.9 })).toEqual({ level: "human_review", reason: "low_confidence" });
  });

  it("keeps human and escalated review as Jev chose them", () => {
    expect(reviewOutcome(ok("human_review", 0.9))).toEqual({ level: "human_review", reason: null });
    expect(reviewOutcome(ok("escalated_review", 1))).toEqual({ level: "escalated_review", reason: null });
  });

  it("fails closed: any failure is human review", () => {
    for (const reason of ["no_api_key", "http_error", "timeout", "network_error", "invalid_response", "refusal", "missing_answer"] as const) {
      expect(reviewOutcome({ ok: false, model: "m", reason, usage: null })).toEqual({ level: "human_review", reason });
    }
  });
});
