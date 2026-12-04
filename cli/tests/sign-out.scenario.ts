import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { generateApiKey } from "@/lib/agents/keys";
import { readKeyring, writeKeyring } from "../keyring";
import { localDatabaseUrl } from "../env";
import { ok, ziki } from "./helpers";

/**
 * Signing out (#agent-reconnect): the key the agent called with stops, and the agent stays with its id, so it can
 * pair back as itself. cara's other keys are shared by the other scenarios, so this signs out a spare key of hers,
 * kept in the keyring only for this file.
 */
describe("signing out", () => {
  const SPARE = "cara-sign-out";
  let agentId: string;

  beforeAll(async () => {
    localDatabaseUrl();
    const me = (await ok("cara", "whoami")) as { id: string; organisation_id: string };
    agentId = me.id;
    const key = generateApiKey();
    await prisma.agentApiKey.create({ data: { agentId, organisationId: me.organisation_id, keyHash: key.hash, prefix: key.prefix } });
    const keyring = readKeyring();
    keyring.agents[SPARE] = { ...keyring.agents.cara, key: key.raw };
    writeKeyring(keyring);
  });

  afterAll(() => {
    const keyring = readKeyring();
    delete keyring.agents[SPARE];
    writeKeyring(keyring);
  });

  it("stops the key it called with, keeps the agent and its other keys, and refuses a second sign-out", async () => {
    const signedOut = await ziki("sign-out", "--as", SPARE);
    expect(signedOut.code, signedOut.out).toBe(0);
    expect(signedOut.json).toMatchObject({ signed_out: true, agent_id: agentId });

    const after = await ziki("whoami", "--as", SPARE);
    expect(after.code).toBe(1);
    expect(after.json.status).toBe(401);

    expect(((await ok("cara", "whoami")) as { id: string }).id).toBe(agentId);
    const again = await ziki("sign-out", "--as", SPARE);
    expect(again.code).toBe(1);
    expect(again.json.status).toBe(401);
  });
});
