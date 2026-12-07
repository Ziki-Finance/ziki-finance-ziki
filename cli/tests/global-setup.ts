import { loadDotEnv, localServerUrl } from "../env";
import { run } from "../run";
import { writeKeyring } from "../keyring";
import { loadFixtures } from "../../scripts/dev/fixtures/load";
import { CLI_TEST_WORKERS, sandboxFor } from "./sandboxes";

/**
 * Before any scenario: the local server and database must be up (fail fast
 * with the reason if not), then each worker's `cli-test-<n>` sandbox is
 * rebuilt from scratch with fresh agent keys (cli/tests/sandboxes.ts), and the
 * Demo organisation is loaded from the checked-in fixtures (scripts/dev/fixtures),
 * so every run has realistic data beside the sandboxes.
 */
export default async function setup(): Promise<void> {
  loadDotEnv();
  const lines: string[] = [];
  const io = { out: (text: string) => lines.push(text), err: (text: string) => lines.push(text) };
  // All at once (#796): each sandbox and keyring is named to setup, not read from the environment, so they can't race.
  const { setupSandbox, disconnect } = await import("../setup");
  const serverUrl = localServerUrl();
  try {
    await Promise.all(
      Array.from({ length: CLI_TEST_WORKERS }, async (_, index) => {
        const { sandbox, keyring } = sandboxFor(index + 1);
        const built = await setupSandbox({ reset: true, serverUrl, sandbox });
        writeKeyring({ serverUrl: built.serverUrl, current: built.current, agents: built.agents }, keyring);
      }),
    );
  } catch (error) {
    throw new Error(`CLI tests need a local database and server.\n${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await disconnect();
  }
  await loadFixtures({ quiet: true });
  if ((await run(["doctor"], io)) !== 0) {
    throw new Error(`CLI tests need the local server running (\`pnpm dev\`).\n${lines.join("\n")}`);
  }
}
