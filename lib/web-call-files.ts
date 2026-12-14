import "server-only";
import { IssueApiError } from "@/lib/agent-api/errors";
import { checkCallFiles, withFileLinks, type CallFile } from "@/lib/call-files";

type Sender = { organisationId: string; projectId?: string | null; userId: string; source: string; bugId?: string | null };

/**
 * The files a person sent with a form or a chat message, checked, and the text sent with them, its `file:<filename>`
 * links turned into the files' addresses; or the message to show. Nothing is stored yet.
 */
export async function webCallFiles(
  parts: readonly unknown[],
  { userId, ...sender }: Sender,
  text = "",
): Promise<{ files: CallFile[]; text: string; error?: undefined } | { error: string }> {
  try {
    const files = await checkCallFiles(parts, { ...sender, actor: { kind: "user", userId } });
    return { files, text: withFileLinks(text, files) };
  } catch (error) {
    return { error: callFileMessage(error) };
  }
}

/** The message of a refused file, a full quota included. Anything else isn't the sender's to fix and is thrown on. */
export function callFileMessage(error: unknown): string {
  if (error instanceof IssueApiError) return error.message;
  throw error;
}
