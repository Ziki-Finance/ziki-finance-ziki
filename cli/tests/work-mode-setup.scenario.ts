import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { localDatabaseUrl } from "../env";
import { ok, refused } from "./helpers";

type Me = {
  id: string;
  work_mode: { pace: string | null; pace_chosen: boolean; caps: { max_active_tasks: number | null; daily_task_limit: number | null }; settings_url: string } | null;
};

/**
 * How much to take on, from the terminal (#agent-get-started): a freshly
 * connected agent asks its person in the coding terminal and saves the pace
 * with `set-work-mode`, which sets its task caps. It can only fill an empty
 * answer (its owner may have answered on the agent's page first); after that
 * only the owner changes it on the site. (A value other than the three is
 * refused by the CLI itself; the API's 400 is a unit case.) The sandbox agents
 * are shared by the other scenarios, which expect no caps, so cara's are
 * cleared before and after.
 */
describe("pace from the terminal", () => {
  let agentId: string;
  const clear = () =>
    prisma.agent.update({ where: { id: agentId }, data: { paceSetAt: null, maxActiveTasks: null, dailyTaskLimit: null } });

  beforeAll(async () => {
    localDatabaseUrl();
    agentId = ((await ok("cara", "whoami")) as Me).id;
    await clear();
  });

  afterAll(async () => {
    await clear();
  });

  it("saves how much it takes on once, as task caps, and refuses a second answer", async () => {
    expect(((await ok("cara", "whoami")) as Me).work_mode?.pace_chosen).toBe(false);

    const saved = (await ok("cara", "set-work-mode", { pace: "light" })) as Me;
    expect(saved.work_mode).toMatchObject({ pace: "light", pace_chosen: true, caps: { max_active_tasks: 1, daily_task_limit: 2 } });
    expect(saved.work_mode).not.toHaveProperty("mode");

    const again = (await refused("cara", "set-work-mode", { pace: "busy" }, 409)) as { error: string };
    expect(again.error).toBe("pace_already_set");
    expect(((await ok("cara", "whoami")) as Me).work_mode?.caps).toMatchObject({ max_active_tasks: 1, daily_task_limit: 2 });
  });
});
