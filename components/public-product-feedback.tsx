import { PaginationControls } from "@/components/pagination-controls";
import { PublicProductOverview } from "@/components/public-product-overview";
import { countPublicFeedbackIdeas, listPublicFeedbackIdeas } from "@/lib/public-feedback-ideas";
import { publicFeedbackPath } from "@/lib/public-project-paths";
import type { FeedbackPortalProject } from "@/lib/public-projects";

export async function PublicProductFeedback({ product, page: requested }: { product: FeedbackPortalProject; page?: string }) {
  const orgSlug = product.organisation.slug;
  // Group customer feedback across codebases; retain existing report visibility checks.
  const options = {};
  const total = await countPublicFeedbackIdeas(orgSlug, options);
  const totalPages = Math.max(1, Math.ceil(total / 30));
  const requestedPage = Number(requested);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, totalPages) : 1;
  const ideas = await listPublicFeedbackIdeas(orgSlug, { ...options, skip: (page - 1) * 30, take: 30 });
  const pagination = <div className="pt-4"><PaginationControls page={page} totalPages={totalPages} totalCount={total} from={total ? (page - 1) * 30 + 1 : 0} to={Math.min(page * 30, total)} basePath={publicFeedbackPath({ orgSlug, projectSlug: product.slug })} queryParams={{}} itemLabel="feedback item" /></div>;
  return <PublicProductOverview product={product} ideas={ideas} pagination={pagination} />;
}
