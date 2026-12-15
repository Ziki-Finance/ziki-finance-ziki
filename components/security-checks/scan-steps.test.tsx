import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ScanSteps } from "./scan-steps";

describe("ScanSteps (18 Nov call: each scan on its own page)", () => {
  it("opens the quick scan's page and the deeper scan's own page, and marks the page you're on", () => {
    const html = renderToStaticMarkup(<ScanSteps quickFound={9} phase="checking" done={3} total={9} checkId="c1" current="deeper" />);
    expect(html).toContain('href="/security/checks/c1"');
    expect(html).toContain('href="/security/checks/c1/deeper"');
    const marked = html.match(/<a[^>]*aria-current="page"[^>]*>/g) ?? [];
    expect(marked).toHaveLength(1);
    expect(marked[0]).toContain('href="/security/checks/c1/deeper"');
    expect(html).toContain("Agents checking · 3 of 9");
  });

  it("says where each step stands without repeating the counts", () => {
    const html = renderToStaticMarkup(<ScanSteps quickFound={6} deepFound={3} phase="done" done={9} total={9} checkId="c1" />);
    expect(html).not.toContain("found");
    expect(html).not.toContain("(in progress)");
  });
});

describe("ScanSteps: the code scan (18 Nov call)", () => {
  it("opens the Code scan page at any time, even while the deeper scan is planning", () => {
    const html = renderToStaticMarkup(<ScanSteps quickFound={9} phase="planning" done={0} total={0} checkId="c1" />);
    expect(html).toContain('href="/security/checks/c1/code"');
  });

  it("always opens the website's own Code scan page, and says in plain words where the code scan stands", () => {
    const step = (codeScan: { checkId: string; finished: boolean; stopped?: boolean; found: number } | null) =>
      renderToStaticMarkup(<ScanSteps quickFound={9} phase="done" done={9} total={9} checkId="c1" codeScan={codeScan} />);
    expect(step(null)).toContain("Not started");
    const connected = step({ checkId: "code1", finished: false, found: 2 });
    expect(connected).toContain('href="/security/checks/c1/code"');
    expect(connected).not.toContain('href="/security/checks/code1"');
    // Agents start reading the code as soon as it's connected.
    expect(connected).toContain("Full check running");
    expect(step({ checkId: "code1", finished: true, found: 2 })).toContain("Done");
    expect(step({ checkId: "code1", finished: false, stopped: true, found: 2 })).toContain("(stopped)");
  });
});
