import { prisma } from "@/lib/prisma";
import { requireAgent } from "@/lib/agents/require-agent";
import { optionalUser } from "@/lib/auth-helpers";
import { buildLlmsResponse, loadInstructionDocument, type InstructionDocument } from "@/lib/llms-docs";

const notFound = () => new Response("Not Found\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/**
 * `/<org>/ziki.md` and `/<org>/ziki-api.md` (#ziki-docs): one of the organisation's two documents, the template plus
 * its own sections, as Markdown. Read with one of its agents' keys, or signed in as a member; anything else is 404.
 */
export async function serveInstructionDocument(request: Request, org: string, document: InstructionDocument): Promise<Response> {
  const organisation = await prisma.organisation.findFirst({
    where: { slug: decodeURIComponent(org), archivedAt: null },
    select: { id: true, name: true },
  });
  if (!organisation) return notFound();

  if (request.headers.get("authorization")) {
    // A key works in its own organisation only; the gate lets an unfinished profile read this (lib/agents/work-gate.ts).
    const agent = await requireAgent(request).catch(() => null);
    if (!agent || agent.organisationId !== organisation.id) return notFound();
  } else {
    const user = await optionalUser();
    if (!user) return notFound();
    if (user.role !== "super_admin") {
      const member = await prisma.membership.findFirst({ where: { userId: user.id, organisationId: organisation.id }, select: { id: true } });
      if (!member) return notFound();
    }
  }
  return buildLlmsResponse(request, await loadInstructionDocument(document, organisation), "text/markdown; charset=utf-8");
}
