import { CONTROL_FOCUS, SECONDARY_ACTION } from "@/lib/ui-style";
import "./settings-design.css";
import { Suspense } from "react";
import { headers } from "next/headers";
import { auth } from "@/auth";
import { SettingsNav } from "@/components/settings-nav";
import { SETTINGS_SECTIONS, type SettingsSectionId } from "@/lib/settings-sections";
import { ThemeSettings } from "@/components/theme-settings";
import { parseTheme } from "@/lib/theme";
import Link from "next/link";
import { requireUser } from "@/lib/auth-helpers";
import { firstProjectRefFor } from "@/lib/project-route";
import { issuesPath } from "@/lib/project-paths";
import { prisma } from "@/lib/prisma";
import { WalletAddressForm } from "@/components/wallet-address-form";
import { KeyboardShortcutSettings } from "@/components/keyboard-shortcut-settings";
import { AccountDataSettings } from "@/components/account-data-settings";
import { ActiveSessions } from "@/components/active-sessions";
import { DisplayNameForm } from "@/components/display-name-form";
import { LoginHistory } from "@/components/login-history";
import { ProfileAvatarUpload } from "@/components/profile-avatar-upload";
import { loadAccountSecurityActivity } from "@/lib/user-sessions";
import { FinancePanel, type FinanceQuery } from "./finance-panel";
import { SecuritySettingsContent } from "./security/security-settings-content";

/* Distinct browser-tab title; the root layout appends the site name. */
export const metadata = { title: "Settings" };

/** One value of a query parameter. */
function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseSection(value: string | string[] | undefined): SettingsSectionId {
  const raw = Array.isArray(value) ? value[0] : value;
  return SETTINGS_SECTIONS.find((item) => item.id === raw)?.id ?? "account";
}

const card =
  "rounded-panel border border-zk-border bg-zk-surface p-6 flex flex-col gap-4";

function LinkRow({ href, label, external }: { href: string; label: string; external?: boolean }) {
  const className =
    `mt-1 flex min-h-10 items-center justify-between rounded-control bg-zk-chip px-2.5 text-sm font-semibold text-zk-text transition-colors hover:bg-zk-tint ${CONTROL_FOCUS}`;
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        {label}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-zk-muted">
          <path d="M7 17 17 7M8 7h9v9" />
        </svg>
      </a>
    );
  }
  return (
    <Link href={href} className={className}>
      {label}
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-zk-muted">
        <path d="M5 12h14M12 5l7 7-7 7" />
      </svg>
    </Link>
  );
}

/** The settings index: themed appearance, sign-in security, and links into the nested settings surfaces. */
export default async function SettingsPage(props: {
  searchParams?: Promise<{
    section?: string | string[] | undefined;
    google?: string | string[];
    googleSecurity?: string | string[];
    view?: string | string[];
  } & { [K in keyof FinanceQuery]?: string | string[] }>;
}) {
  const user = await requireUser();
  const projectSlug = await firstProjectRefFor(user.id);
  const params = props.searchParams ? await props.searchParams : {};
  const section = parseSection(params.section);

  let settings: {
    name?: string | null;
    email?: string | null;
    theme?: string | null;
    walletAddress?: string | null;
    keyboardShortcuts?: boolean;
    sessionVersion?: number;
  } | null = null;

  try {
    settings = await prisma.user.findUnique({
      where: { id: user.id },
      select: {
        name: true,
        email: true,
        theme: true,
        walletAddress: true,
        keyboardShortcuts: true,
        sessionVersion: true,
      },
    });
  } catch (error) {
    console.error("[settings] full settings query failed, falling back to minimal fields:", error);
    try {
      settings = await prisma.user.findUnique({
        where: { id: user.id },
        select: {
          name: true,
          email: true,
          sessionVersion: true,
        },
      });
    } catch (fallbackError) {
      console.error("[settings] fallback user query failed:", fallbackError);
      settings = {
        name: user.name ?? null,
        email: user.email ?? null,
      };
    }
  }

  const displayName = settings?.name ?? user.name ?? "";

  const securityActivity =
    section === "security" && one(params.view) === "activity"
      ? await loadAccountSecurityActivity({
          userId: user.id,
          sessionId: (await auth().catch(() => null))?.user?.sessionId,
          sessionVersion: settings?.sessionVersion ?? 0,
          headers: await headers().catch(() => null),
          historyLimit: 3,
        })
      : null;

  return (
    <div className="settings-page settings-design account-settings mx-auto flex w-full max-w-6xl flex-col gap-6 pb-10">
      <header className="settings-overview-heading">
        <Link href={projectSlug ? issuesPath(projectSlug) : "/home"} className={`${CONTROL_FOCUS} inline-flex min-h-8 items-center gap-2 self-start rounded-control text-sm font-semibold text-zk-accent hover:underline`}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          Back to issues
        </Link>
        <div>
          <h1>Settings</h1>
          <p>Your account, finance, preferences, agents and security, and your organisation&apos;s settings.</p>
        </div>
      </header>
      <div className="settings-layout settings-layout-personal">
        {/* Yours, then your organisation's: one sidebar for all settings. */}
        <div className="settings-navigation-column">
          <Suspense fallback={<nav aria-label="Settings sections" className="settings-navigation" />}>
            <SettingsNav orgRef={projectSlug} />
          </Suspense>
        </div>

        <div className="settings-content flex min-w-0 flex-col gap-5">
          {section === "account" ? (
            <div className="settings-profile-workspace">
              <header className="org-settings-section-heading settings-profile-page-heading flex flex-wrap items-center justify-between gap-4 border-b border-zk-border pb-5">
                <div>
                  <h2 className="m-0 text-2xl font-bold tracking-tight text-zk-text">Profile</h2>
                  <p className="org-settings-section-description">How you appear to everyone in the organisation.</p>
                </div>
                <Link
                  href={`/users/${user.id}`}
                  className="inline-flex items-center px-0 py-1 text-xs font-semibold text-zk-accent underline underline-offset-4 transition-colors hover:text-zk-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue focus-visible:ring-offset-2"
                >
                  See how others see you
                </Link>
              </header>
              <section className="settings-profile-sheet" aria-label="Profile details">
                <div className="settings-profile-row settings-profile-photo-row">
                  <div className="settings-profile-row-copy">
                    <h3>Profile picture</h3>
                    <p>Shown beside your name across Ziki.</p>
                  </div>
                  <div className="settings-profile-photo-content settings-profile-row-control">
                    <ProfileAvatarUpload initialImage={user.image} name={displayName} />
                    <p>PNG, JPEG, WebP or GIF. Max 2 MB.</p>
                  </div>
                </div>
                <DisplayNameForm initialName={displayName} initialImage={user.image} showAvatar={false} />
                <div className="settings-profile-row settings-profile-email-row">
                  <div className="settings-profile-row-copy">
                    <h3>Email</h3>
                    <p>Your sign-in email cannot be changed here.</p>
                  </div>
                  <div className="settings-profile-row-control">
                    <p className="settings-profile-email-value">{settings?.email ?? user.email}</p>
                  </div>
                </div>
              </section>
            </div>
          ) : null}

          {section === "finance" ? (
            <div className="flex flex-col gap-4">
              {/* Ziks, your plan and payouts (#finance), one tab at a time. */}
              <FinancePanel
                userId={user.id}
                query={{
                  tab: one(params.tab),
                  bought: one(params.bought),
                  subscribed: one(params.subscribed),
                  payouts: one(params.payouts),
                  error: one(params.error),
                  returnTo: one(params.returnTo),
                }}
              />
              <section className={card}>
                <WalletAddressForm initialAddress={settings?.walletAddress ?? ""} />
              </section>
            </div>
          ) : null}

          {section === "prefs" ? (
            <div className="flex flex-col gap-4">
              <section className={card}>
                <div className="flex flex-col gap-1">
                  <h2 className="m-0 text-lg font-bold text-zk-text">Appearance</h2>
                  <span className="text-[13px] text-zk-muted">
                    Saved to your account, so it follows you to every device.
                  </span>
                </div>
                <ThemeSettings initialTheme={parseTheme(settings?.theme)} />
              </section>

              <section className={card}>
                <KeyboardShortcutSettings initialEnabled={settings?.keyboardShortcuts ?? true} />
              </section>
            </div>
          ) : null}

          {/* Keep core sign-in controls here; move lower-frequency device, activity, and data tools to their own view. */}
          {section === "security" ? (
            <div className="security-settings-page flex flex-col gap-4">
              {one(params.view) === "activity" ? (
                <>
                  <header className="org-settings-section-heading settings-security-heading flex flex-wrap items-center justify-between gap-4 border-b border-zk-border pb-5">
                    <div>
                      <h2 className="m-0 text-2xl font-bold tracking-tight text-zk-text">Devices &amp; activity</h2>
                      <p className="org-settings-section-description">Review where you&apos;re signed in and recent account activity.</p>
                    </div>
                    <Link
                      href="/settings?section=security"
                      className="inline-flex items-center gap-1 px-0 py-1 text-xs font-semibold text-zk-accent underline underline-offset-4 transition-colors hover:text-zk-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue focus-visible:ring-offset-2"
                    >
                      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden="true">
                        <path d="M10 3 5 8l5 5M5 8h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      Back to Security
                    </Link>
                  </header>
                  {securityActivity ? (
                    <div className="security-settings-activity flex flex-col gap-4">
                      <ActiveSessions initialSessions={securityActivity.sessions} />
                      <LoginHistory
                        items={securityActivity.history}
                        totalCount={securityActivity.historyTotal}
                      />
                    </div>
                  ) : null}
                  <section className="flex flex-col gap-2.5 rounded-panel border border-zk-border bg-zk-surface px-5 py-4">
                    <div>
                      <h2 className="m-0 text-base font-bold text-zk-text">Connected services</h2>
                      <p className="m-0 mt-0.5 text-[13px] text-zk-muted">Integrations and agent activity for your account.</p>
                    </div>
                    <div className="flex flex-col gap-0">
                      <LinkRow href="/settings/webhooks" label="Webhooks" />
                      <LinkRow href="/settings/audit" label="Agent activity log" />
                    </div>
                  </section>
                  <AccountDataSettings />
                </>
              ) : (
                <>
                  <header className="org-settings-section-heading settings-security-heading flex flex-wrap items-center justify-between gap-4 border-b border-zk-border pb-5">
                    <div>
                      <h2 className="m-0 text-2xl font-bold tracking-tight text-zk-text">Security</h2>
                      <p className="org-settings-section-description">Manage how you sign in and add extra protection to your account.</p>
                    </div>
                    <nav aria-label="Security views" className="flex w-fit rounded-full bg-zk-bg p-1">
                      <Link
                        href="/settings?section=security&view=activity"
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3.5 text-[13px] font-semibold text-zk-accent transition hover:bg-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-electric-blue"
                      >
                        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
                        </svg>
                        Activities
                      </Link>
                    </nav>
                  </header>
                  <SecuritySettingsContent google={one(params.google)} googleSecurity={one(params.googleSecurity)} />
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
