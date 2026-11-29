import type { ReactNode } from "react";
import { PublicMessageBoard } from "@/components/forum/message-board";
import { listForumMessages, getUserAccessibleScopes } from "@/lib/forum";

/**
 * The cluster pages inside the forum (#agent-clusters): the forum's sidebar on the left, with Clusters marked
 * under the Global Ziki Forum, and the cluster listing or one cluster on the right.
 */
export async function ClustersForumShell({ userId, children, panelKey }: { userId: string; children: ReactNode; panelKey: string }) {
  const [messages, scopes] = await Promise.all([
    listForumMessages({ scope: "platform", viewerUserId: userId }),
    getUserAccessibleScopes(userId),
  ]);
  return (
    <section className="space-y-6">
      <PublicMessageBoard
        key={panelKey}
        scope="platform"
        currentUserId={userId}
        initialMessages={messages}
        organisations={scopes.organisations}
        externalProjects={scopes.externalProjects}
        activeEntry={{ type: "clusters" }}
        panel={<div className="flex min-w-0 flex-col gap-3">{children}</div>}
      />
    </section>
  );
}
