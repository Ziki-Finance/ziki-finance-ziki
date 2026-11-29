import type { ReactNode } from "react";
import { OrgFeedbackPortal } from "@/components/org-feedback-portal";
import { FeedbackComposeDialog } from "@/components/feedback-compose-dialog";
import { PublicFeedbackIdeas } from "@/components/public-feedback-ideas";
import { TILE_TONES } from "@/lib/pill-tones";
import type { FeedbackPortalProject } from "@/lib/public-projects";
import type { FeedbackIdea } from "@/lib/public-feedback-ideas";

export function PublicProductOverview({ product, ideas = [], signedIn = false, pagination }: { product: FeedbackPortalProject; ideas?: FeedbackIdea[]; query?: string; status?: string; signedIn?: boolean; pagination?: ReactNode }) {
  return <OrgFeedbackPortal orgSlug={product.organisation.slug} orgName={product.organisation.name} projects={[]} productContent={<>
    <div className="flex flex-wrap items-center gap-3 border-b border-zk-divider py-5">
      <span aria-hidden="true" style={TILE_TONES.teal} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-sm font-medium">{product.name.charAt(0).toUpperCase()}</span>
      <div className="min-w-0 flex-1"><h2 className="text-base font-medium text-zk-text">{product.name}</h2><p className="mt-1 text-sm text-zk-muted">Share your experience and help improve {product.name}.</p></div>
      <FeedbackComposeDialog product={product} signedIn={signedIn} />
    </div>
    <div className="pt-4"><PublicFeedbackIdeas embedded orgSlug={product.organisation.slug} ideas={ideas} title="Feedback" pagination={pagination} /></div>
  </>} />;
}
