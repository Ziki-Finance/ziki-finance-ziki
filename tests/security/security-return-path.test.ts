import { describe, expect, it } from "vitest";

import { securityReturnPath } from "@/lib/security-return-path";
import { codeScanPage } from "@/lib/security-checks/code-scan-page";

describe("after creating a first workspace from Security (#security-checks)", () => {
  it("goes back to Security with the scanned site", () => {
    expect(securityReturnPath("/security?target=yourshop.com")).toBe("/security?target=yourshop.com");
    expect(securityReturnPath("/security")).toBe("/security");
  });

  it("goes nowhere else: other pages, other sites and tricks fall back to home", () => {
    for (const next of ["/settings", "/securityx", "https://evil.example/security", "//evil.example/security", "/login?callbackUrl=/security", null, undefined, ""]) {
      expect(securityReturnPath(next)).toBeNull();
    }
  });
});

describe("a code scan's pages send you to its website's Code scan page (18 Nov call)", () => {
  it("keeps a finding's Fix it for me, and nothing else", () => {
    expect(codeScanPage("site1")).toBe("/security/checks/site1/code");
    expect(codeScanPage("site1", { fix: ["r1", "r2"] })).toBe("/security/checks/site1/code?fix=r1%2Cr2");
  });
});
