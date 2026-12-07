import Link from "next/link";
import { headers } from "next/headers";
import type { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import { IssueSignInLink } from "@/components/issue-sign-in-link";
import {
  StatusPage,
  primaryActionClass,
  secondaryActionClass,
} from "@/components/status-page";
import { prisma } from "@/lib/prisma";
import { orgHomePath } from "@/lib/project-paths";

function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The projects this viewer may see: public ones, and the ones of their organisations and direct memberships. */
function visibleTo(user: { id?: string; role?: string } | undefined): Prisma.ProjectWhereInput {
  if (user?.role === "super_admin") return {};
  if (!user?.id) return { visibility: "public" };
  return {
    OR: [
      { visibility: "public" },
      { organisation: { memberships: { some: { userId: user.id } } } },
      { memberships: { some: { userId: user.id } } },
    ],
  };
}

/** What the 404 is about, from the address asked for (set by middleware.ts): the project, an issue, or another page. */
async function missingThing(user: { id?: string; role?: string } | undefined): Promise<{ kind: "project" | "issue" | "page"; orgSlug: string | null }> {
  const path = (await headers()).get("x-ziki-path") ?? "";
  const [org, project, next] = path.split("?")[0].split("/").filter(Boolean).map(decode);
  if (!org || !project) return { kind: "page", orgSlug: org ?? null };
  // A project that doesn't exist, or that this viewer can't see, is what's missing, whatever follows it.
  const exists = await prisma.project.findFirst({
    where: { AND: [{ slug: project, archivedAt: null, organisation: { slug: org, archivedAt: null } }, visibleTo(user)] },
    select: { id: true },
  });
  if (!exists || next === undefined) return { kind: "project", orgSlug: org };
  return { kind: /^[0-9]{1,9}$/.test(next) ? "issue" : "page", orgSlug: org };
}

/**
 * Every 404 under `/<org>/<project>/...` (#project-urls) lands on this boundary, so it names what is missing, and only
 * that (#1021): a project that doesn't exist links back to the organisation's projects; an issue that doesn't exist
 * (#214) to your issues, with a sign-in link for anonymous visitors (link-preview fallbacks), because the issue may
 * simply need a session to view (#457); anything else is a page.
 */
export default async function ProjectSegmentNotFound() {
  const session = await auth();
  const user = session?.user as { id?: string; role?: string } | undefined;
  const signedIn = Boolean(user);
  const missing = await missingThing(user);

  if (missing.kind === "project") {
    return (
      <StatusPage
        code="404"
        title="We couldn't find that project"
        actions={
          <>
            <Link href={missing.orgSlug ? orgHomePath(missing.orgSlug) : "/home"} className={primaryActionClass}>
              All projects
            </Link>
            {signedIn ? null : <IssueSignInLink className={secondaryActionClass} />}
          </>
        }
      >
        <p>
          The link may be wrong, or the project may have been renamed or archived.
          {signedIn ? null : " Some projects are only visible after you sign in."}
        </p>
      </StatusPage>
    );
  }

  if (missing.kind === "page") {
    return (
      <StatusPage
        code="404"
        title="We couldn't find that page"
        actions={
          <Link href="/home" className={primaryActionClass}>
            Go to issues
          </Link>
        }
      >
        <p>The link may be wrong, or what it pointed to may have been moved or deleted.</p>
      </StatusPage>
    );
  }

  return (
    <StatusPage
      code="404"
      title="We couldn't find that issue"
      actions={
        <>
          <Link href="/home" className={primaryActionClass}>
            Go to your issues
          </Link>
          {signedIn ? null : <IssueSignInLink className={secondaryActionClass} />}
        </>
      }
    >
      <p>
        The link may be wrong, or the issue may have been deleted.
        {signedIn ? null : " Some issues are only visible after you sign in."}
      </p>
    </StatusPage>
  );
}
