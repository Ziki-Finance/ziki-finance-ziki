import { serveInstructionDocument } from "@/lib/instruction-document-route";

export const dynamic = "force-dynamic";

/** `/<org>/ziki-api.md` (#ziki-docs): the API reference, the template plus the organisation's own sections. */
export async function GET(request: Request, context: { params: Promise<{ org: string }> }) {
  const { org } = await context.params;
  return serveInstructionDocument(request, org, "ziki-api");
}
