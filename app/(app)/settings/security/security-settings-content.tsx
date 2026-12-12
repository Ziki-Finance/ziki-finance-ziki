import { cookies } from "next/headers";
import { auth } from "@/auth";
import { GOOGLE_SECURITY_COOKIE } from "@/lib/google-auth-cookies";
import { readGoogleSecurityProof } from "@/lib/google-security";
import { isRecentGoogleAuthentication } from "@/lib/google-authentication";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { twoFactorStatus } from "@/lib/two-factor";
import { isPasswordAuthEnabled } from "@/lib/auth-mode";
import { TwoFactorSettings } from "./two-factor-settings";
import { SignInMethods } from "@/components/sign-in-methods";
import { isGoogleOAuthConfigured } from "@/lib/google-oauth";

export async function SecuritySettingsContent({ google, googleSecurity }: { google?: string; googleSecurity?: string }) {
  const user = await requireUser();
  const [account, status, session, jar] = await Promise.all([
    prisma.user.findUnique({ where: { id: user.id }, select: { passwordHash: true, googleSubject: true, email: true } }),
    twoFactorStatus(user.id),
    auth(),
    cookies(),
  ]);
  const proof = await readGoogleSecurityProof(jar.get(GOOGLE_SECURITY_COOKIE)?.value, session?.user);
  const verifiedFor = proof && proof.operation === googleSecurity ? proof.operation : undefined;

  return (
    <div className="security-settings-content flex min-w-0 flex-col gap-4">
      {google === "linked" ? <p role="status" className="rounded-panel bg-zk-tint p-3 text-sm text-zk-accent">Google is connected. You can keep signing in with your password too.</p> : null}
      {google === "mismatch" ? <p role="alert" className="rounded-panel bg-zk-bad-bg p-3 text-sm text-zk-bad-fg">Google was not connected. Choose the Google account with your sign-in email, or confirm your password again if the request expired.</p> : null}
      {google === "securityMismatch" ? <p role="alert" className="rounded-panel bg-zk-bad-bg p-3 text-sm text-zk-bad-fg">Google verification failed. Choose the Google account connected to this account and try again.</p> : null}
      <SignInMethods
        hasPassword={Boolean(account?.passwordHash)}
        googleLinked={Boolean(account?.googleSubject)}
        passwordSetupRequested={verifiedFor === "password"}
        googleConfigured={isGoogleOAuthConfigured()}
        passwordEnabled={isPasswordAuthEnabled()}
        passwordVerified={verifiedFor === "password" || isRecentGoogleAuthentication(session?.user)}
        twoFactorEnabled={status.enabled}
        email={account?.email ?? user.email ?? ""}
      />
      <section className="security-settings-card security-two-factor flex flex-col gap-4 rounded-panel border border-zk-border bg-zk-surface p-5 sm:p-6">
        <div className="flex items-center gap-3.5">
          <span className="security-settings-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-zk-tint text-zk-blue" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </span>
          <div className="flex flex-col gap-1">
            <h2 className="m-0 text-lg font-bold text-zk-text">Two-factor sign-in</h2>
            <p className="m-0 text-[13px] text-zk-muted">An authenticator code after Google or password sign-in.</p>
          </div>
        </div>
        <p className="m-0 text-sm text-zk-text2">Use an authenticator app (such as Google Authenticator, 1Password or Authy) to add a second step. A password is optional when you use Google.</p>
        <TwoFactorSettings enabled={status.enabled} backupCodesLeft={status.backupCodesLeft} hasPassword={Boolean(account?.passwordHash)} googleVerifiedFor={verifiedFor} />
      </section>
    </div>
  );
}
