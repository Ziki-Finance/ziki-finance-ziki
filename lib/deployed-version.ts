import { cleanEnv } from "@/lib/env-clean";

/** The deployed commit when the platform exposes one (#539). */
export function deployedCommit(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return (
    cleanEnv(env.SOURCE_COMMIT) ??
    cleanEnv(env.VERCEL_GIT_COMMIT_SHA) ??
    cleanEnv(env.GIT_COMMIT) ??
    undefined
  );
}
