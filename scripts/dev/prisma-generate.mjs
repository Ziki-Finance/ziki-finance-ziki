#!/usr/bin/env node
/**
 * `pnpm db:generate`: regenerate the Prisma client (#1596).
 *
 * On Windows a running `next dev` keeps the Prisma query engine (a .dll) loaded, so `prisma generate` can't replace
 * it and fails halfway with EPERM, leaving the types out of date. This checks for this checkout's dev server first
 * (its .next/dev/lock names a live process) and, on Windows, says to stop it rather than failing halfway. Elsewhere,
 * or with no dev server running, it just generates.
 */
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isAlive, toolCommand } from "../verify/lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function devLock() {
  const file = path.join(ROOT, ".next", "dev", "lock");
  if (!existsSync(file)) return null;
  try {
    const lock = JSON.parse(readFileSync(file, "utf8"));
    return isAlive(lock.pid) ? lock : null;
  } catch {
    return null;
  }
}

const lock = devLock();
if (process.platform === "win32" && lock) {
  console.error(
    `[db:generate] This checkout's dev server is running (pid ${lock.pid}, port ${lock.port}). On Windows it keeps the Prisma ` +
      "engine file open, so generating now would fail with EPERM and leave the types out of date. Stop the dev server, " +
      "run `pnpm db:generate` again, then start the dev server.",
  );
  process.exit(1);
}

const [command, prefix] = toolCommand(ROOT, "prisma");
const result = spawnSync(command, [...prefix, "generate"], { cwd: ROOT, stdio: "inherit" });
process.exit(result.status ?? 1);
