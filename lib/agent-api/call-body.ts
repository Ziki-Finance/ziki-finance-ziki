import "server-only";
import type { NextRequest } from "next/server";
import type { AgentContext } from "@/lib/agents/require-agent";
import { IssueApiError } from "@/lib/agent-api/errors";
import { MAX_CALL_BYTES, formatBytes } from "@/lib/attachments";
import { MULTIPART_OVERHEAD_BYTES, readLimitedMultipart } from "@/lib/attachment-body";
import { checkCallFiles, withFileLinks, type CallFile } from "@/lib/call-files";
import { checkPostForSecrets, stringsIn } from "@/lib/security/secret-guard";

const PAYLOAD_HELP = "Send multipart/form-data with the JSON fields as a `payload` part and each file as a `file` part.";

/**
 * An agent call that may carry files: plain JSON, or multipart/form-data with the same JSON in a `payload` part and up
 * to five `file` parts. The files come back checked but not stored; the call stores them with what it writes
 * (`storeCallFiles`). `file:<filename>` in the JSON is already the file's address in `body`.
 */
export async function agentCallBody(agent: AgentContext, request: NextRequest, source: string): Promise<{ body: unknown; files: CallFile[] }> {
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new IssueApiError(400, "Send a valid JSON body.");
    }
    return { body: withFileLinks(body, []), files: [] };
  }
  const read = await readLimitedMultipart(request, MAX_CALL_BYTES + MULTIPART_OVERHEAD_BYTES);
  if (!read.ok) {
    throw new IssueApiError(read.status, read.reason === "too-large" ? `Over the size limit: at most ${formatBytes(MAX_CALL_BYTES)} of files in one call.` : PAYLOAD_HELP);
  }
  const raw = read.form.get("payload") ?? "{}";
  if (typeof raw !== "string") throw new IssueApiError(400, PAYLOAD_HELP);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new IssueApiError(400, "The `payload` part is not valid JSON.");
  }
  if (!body || Array.isArray(body) || typeof body !== "object") throw new IssueApiError(400, "Send an object as the payload.");
  const unknown = [...read.form.keys()].find((key) => key !== "payload" && key !== "file");
  if (unknown) throw new IssueApiError(400, `Unknown part "${unknown}". ${PAYLOAD_HELP}`);

  const sender = { organisationId: agent.organisationId, actor: { kind: "agent" as const, agentId: agent.agentId, agentName: agent.name, ownerId: agent.ownerId }, source };
  // A JSON body was checked before the route ran (#secret-protection); this one only now can be.
  const secrets = await checkPostForSecrets({ ...sender, fields: stringsIn(body) });
  if (!secrets.ok) throw new IssueApiError(422, secrets.message, { code: "secret_detected", secrets: secrets.secrets });
  const files = await checkCallFiles(read.form.getAll("file"), sender);
  return { body: withFileLinks(body, files), files };
}
