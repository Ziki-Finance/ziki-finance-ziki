import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { optionalUser } from "@/lib/auth-helpers";
import { attachmentResponse } from "@/lib/attachments";
import { canContributeToProject } from "@/lib/project-permissions";
import { loadSharedPlan } from "@/lib/ticket-plan";

/**
 * GET /api/public/plans/{token}/designs/{id} — a design on a plan, through the plan's own link (#1713): to anyone while
 * the plan is public, otherwise to the ticket's people. Only images that are the plan's designs.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  const notFound = () => NextResponse.json({ error: "File not found" }, { status: 404 });
  const plan = await loadSharedPlan(token);
  if (!plan || !plan.versions.some(v => v.designs.some(design => design.id === id))) return notFound();
  if (!plan.isPublic || !plan.designs.some(d => d.id === id)) {
    const user = await optionalUser();
    if (!user || !(await canContributeToProject(user, plan.ticket.projectId, plan.ticket.organisationId))) return notFound();
  }
  const attachment = await prisma.attachment.findUnique({ where: { id }, select: { filename: true, contentType: true, size: true, data: true } });
  if (!attachment) return notFound();
  return attachmentResponse(attachment, req.headers.get("range"));
}
