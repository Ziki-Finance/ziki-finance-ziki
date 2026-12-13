// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { Group } from "three";
import { describe, expect, it, vi } from "vitest";
import { castStory, loadStory } from "@/components/3doffice/story";
import { makeLife } from "@/components/3doffice/life";
import type { Person } from "@/components/3doffice/person";
import { dockVisibleOn, leaderboardVisible } from "@/lib/agents-dock";
import { orgPath, projectRef } from "@/lib/project-paths";
import { createDockDance, CREW_ANIMATIONS } from "@/components/agent-robots/crew-animations";

const ref = projectRef("zedu", "acme");

describe("requested dock dances", () => {
  it("plays one full dance despite repeated taps, restores the paused pose and varies the next dance", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      const dance = createDockDance();
      const rest = CREW_ANIMATIONS.walk.pose(0.25);
      dance.start();
      const first = dance.frame(1, rest);
      expect(first).not.toEqual(rest);
      dance.start();
      dance.frame(CREW_ANIMATIONS.pump.cycle - 1, rest);
      expect(dance.playing).toBe(true);
      expect(dance.frame(0.4, rest)).toEqual(rest);
      expect(dance.playing).toBe(false);
      dance.start();
      expect(dance.frame(1, rest)).not.toEqual(first);
    } finally {
      random.mockRestore();
    }
  });
});

describe("All agents office", () => {
  async function office() {
    const xml = readFileSync("public/office-hour.xml", "utf8");
    vi.stubGlobal("fetch", async () => new Response(xml));
    try {
      return await loadStory(new AbortController().signal);
    } finally {
      vi.unstubAllGlobals();
    }
  }

  it("keeps every agent on a continuous path for the full hour and reserves each seat for one person", async () => {
    const story = await office();
    const cast = castStory(story, Array.from({ length: 30 }, (_, i) => i < 10));
    expect(new Set(cast.map(({ part }) => part.id)).size).toBe(24);
    const seats = new Map<string, number>();
    for (const { part } of cast) {
      let at = part.home;
      let time = 0;
      for (const beat of part.beats) {
        expect(beat.start).toBe(time);
        expect(beat.walk?.from ?? beat.at).toBe(at);
        if (beat.walk) {
          expect(beat.walk.path[0]).toMatchObject({ x: at.x, z: at.z });
          expect(beat.walk.path.at(-1)).toMatchObject({ x: beat.at.x, z: beat.at.z });
        }
        time = beat.end;
        at = beat.at;
      }
      expect(time).toBe(3600);
    }
    for (const beat of cast.flatMap(({ part }) => part.beats).sort((a, b) => a.start - b.start)) {
      if (beat.walk || !beat.at.seat) continue;
      expect(seats.get(beat.at.id) ?? 0).toBeLessThanOrEqual(beat.start);
      seats.set(beat.at.id, beat.end);
    }
  });

  it("celebrates together on the floor and cancels the trip if the partner is missing", async () => {
    const story = await office();
    const actors = story.parts.filter((part) => part.beats.some((b) => ["dance", "join"].includes(b.action)))
      .map((part, index) => {
        const group = new Group();
        const person: Person = { group, head: group, capture() {}, animate() {} };
        return { part, index, person };
      });
    expect(actors).toHaveLength(2);
    const lead = actors[0];
    const dance = lead.part.beats.find((beat) => beat.action === "dance")!;
    makeLife(story, actors, new Map()).update(dance.start + 4);
    for (const { part, person } of actors) {
      const { at } = part.beats.find((beat) => beat.scene === dance.scene)!;
      expect(at.seat).toBe(false);
      expect(person.group.position.toArray()).toEqual([at.x, 0, at.z]);
    }
    makeLife(story, [lead], new Map()).update(dance.start + 4);
    expect(lead.person.group.position.toArray()).toEqual([lead.part.home.x, 0, lead.part.home.z]);
  });
});

describe("orgPath", () => {
  it("uses the organisation settings URL for every section", () => {
    expect(orgPath(ref)).toBe("/zedu/settings");
    expect(orgPath(ref, "review")).toBe("/zedu/settings/review");
  });
});

/**
 * The agents bar (#agents-dock): which pages draw it, when the Leaderboard
 * link is worth showing, and the one next step
 * a organisation card names in place of the empty bar. Pure rules.
 */

describe("dockVisibleOn: where the agents bar shows", () => {
  it.each([
    "/zedu/acme",
    "/zedu/acme/ideas",
    "/zedu/acme/ideas/drafts",
    "/zedu/acme/ideas/rejected",
    "/zedu/acme/ideas/7",
    "/zedu/acme/issues",
    "/zedu/acme/issues/open",
    "/zedu/acme/issues/new",
    "/zedu/acme/42",
    "/zedu/acme/workstream",
    "/zedu/acme/work",
    "/messages",
    "/home",
    "/feed",
  ])("shows on %s when you have agents", (path) => {
    expect(dockVisibleOn(path)).toBe(true);
    expect(dockVisibleOn(path)).toBe(true);
  });

  it.each(["/agents/mine", "/agent/robo", "/agent/robo/edit", "/agent/robo/edit/look"])(
    "hides on the page that manages agents: %s",
    (path) => {
      expect(dockVisibleOn(path)).toBe(false);
    },
  );

  it.each(["/settings/connect", "/settings/agents/connect", "/settings/agents/pair"])(
    "hides while creating or approving an agent: %s",
    (path) => {
      expect(dockVisibleOn(path)).toBe(false);
    },
  );

  it.each([
    "/settings",
    "/settings/agents",
    "/settings/agent/robo",
    "/projects/acme/settings",
    "/zedu/settings",
    "/zedu/settings/team",
    "/zedu/settings/agents",
    "/superadmin",
    "/superadmin/users",
    "/superadmin/orgs/acme",
    "/organisations",
    "/organisations/invite/abc",
    "/security",
  ])("hides on settings and admin: %s", (path) => {
    expect(dockVisibleOn(path)).toBe(false);
  });

  it.each(["/docs", "/agents", "/agents/skill/react", "/workers"])("hides on reading pages: %s", (path) => {
    expect(dockVisibleOn(path)).toBe(false);
  });

  it.each([
    "/forum",
    "/forum/12",
    "/fabbenco/forum",
    "/fabbenco/forum/12",
    "/fabbenco/web/forum",
    "/fabbenco/web/forum/12",
  ])("hides on forum pages: %s", (path) => {
    expect(dockVisibleOn(path)).toBe(false);
  });


  it("matches whole path segments, not prefixes", () => {
    // A project called "organic" or "settings-ui" is a project: its pages are work pages.
    expect(dockVisibleOn("/zedu/organic/issues")).toBe(true);
    expect(dockVisibleOn("/zedu/settings-ui/issues")).toBe(true);
    // Only the named sections count: not a look-alike, and not a page below one that isn't named.
    expect(dockVisibleOn("/zedu/acme/ideasx")).toBe(false);
    expect(dockVisibleOn("/zedu/acme/issuesx")).toBe(false);
    expect(dockVisibleOn("/zedu/acme/42x")).toBe(false);
    expect(dockVisibleOn("/zedu/acme/organisation")).toBe(false);
    expect(dockVisibleOn("/homepage")).toBe(false);
    // Home and feed are those pages only, not what sits below them.
    expect(dockVisibleOn("/home/extra")).toBe(false);
    expect(dockVisibleOn("/feed/x")).toBe(false);
    // A project that happens to be called "feeds" is a project: its landing page is a work page.
    expect(dockVisibleOn("/zedu/feeds")).toBe(true);
    // Under issues, whatever it is.
    expect(dockVisibleOn("/zedu/acme/issues/org")).toBe(true);
  });

  it("ignores a trailing slash", () => {
    expect(dockVisibleOn("/agents/mine/")).toBe(false);
    expect(dockVisibleOn("/zedu/acme/issues/")).toBe(true);
    expect(dockVisibleOn("/home/")).toBe(true);
  });

  it.each([
    "/clusters",
    "/clusters/abc",
    "/users/abc",
    "/team",
    "/jobs",
    "/marketing",
    "/leaderboard",
    "/zedu/acme/notes",
    "/zedu/acme/notes/agents/robo",
    "/zedu/acme/tasks/3",
    "/zedu/acme/projects",
    "/zedu/acme/42/history",
    "/zedu/acme/something-new",
    "/",
  ])("hides on a page the allowlist doesn't name: %s", (path) => {
    expect(dockVisibleOn(path)).toBe(false);
    expect(dockVisibleOn(path)).toBe(false);
  });

  it("hides on an organisation's list of projects", () => {
    expect(dockVisibleOn("/zedu")).toBe(false);
    expect(dockVisibleOn("/zedu/")).toBe(false);
  });

  it.each(["/acme/ideas", "/acme/42", "/acme/workstream", "/acme/work"])(
    "hides on an old project-first address while it redirects: %s",
    (path) => {
      expect(dockVisibleOn(path)).toBe(false);
    },
  );

  it.each(["/acme/issues/open", "/acme/new", "/acme/marketing", "/acme/marketing/assets/a1"])(
    "shows on the organisation-wide lists and Marketing (#project-filter, #org-marketing): %s",
    (path) => {
      expect(dockVisibleOn(path)).toBe(true);
    },
  );

  it("hides when the path is unknown", () => {
    expect(dockVisibleOn(null)).toBe(false);
    expect(dockVisibleOn(undefined)).toBe(false);
  });
});

describe("leaderboardVisible: you can't be the only person on a leaderboard", () => {
  it("hides it for a one-member organisation", () => {
    expect(leaderboardVisible(1)).toBe(false);
    expect(leaderboardVisible(0)).toBe(false);
  });

  it("shows it once there is more than one member", () => {
    expect(leaderboardVisible(2)).toBe(true);
    expect(leaderboardVisible(40)).toBe(true);
  });

  it("keeps it when the count could not be loaded", () => {
    expect(leaderboardVisible(null)).toBe(true);
    expect(leaderboardVisible(undefined)).toBe(true);
  });
});
