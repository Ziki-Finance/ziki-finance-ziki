import { BASE_PATH } from "@/lib/base-path";

export type Point = { x: number; z: number };
export type Station = Point & { id: string; seat: boolean; rot: number; name: string };
export type Scene = { start: number; end: number; title: string; remote: boolean; people: string[] };
export type Walk = {
  from: Station;
  path: (Point & { distance: number })[];
  length: number;
  depart: number;
  arrive: number;
  carry: string;
};
export type Beat = {
  start: number;
  end: number;
  at: Station;
  action: string;
  cue: string;
  copies?: number;
  scene?: Scene;
  walk?: Walk;
};
export type Part = { id: string; home: Station; beats: Beat[] };
export type Story = Awaited<ReturnType<typeof loadStory>>;

const seconds = (value: string) => value.split(":").reduce((n, v) => n * 60 + Number(v), 0);
const attr = (node: Element, key: string) => node.getAttribute(key) ?? "";
const facing: Record<string, number> = { N: 0, E: -Math.PI / 2, S: Math.PI, W: Math.PI / 2 };

export function clockLabel(time: number) {
  return [3600, 60, 1].map((d) => String(Math.floor(time / d) % 60).padStart(2, "0")).join(":");
}

/** Decode the storyboard once. Every clock is seconds since the opening shot. */
export async function loadStory(signal: AbortSignal) {
  const response = await fetch(`${BASE_PATH}/office-hour.xml`, { signal });
  if (!response.ok) throw new Error("Office storyboard unavailable");
  const xml = new DOMParser().parseFromString(await response.text(), "application/xml");
  const root = xml.documentElement;
  const floor = root.querySelector("floor");
  if (!floor || root.tagName !== "office-hour") throw new Error("Invalid office storyboard");
  const start = seconds(attr(root, "start"));
  const times = (node: Element) => ({
    start: seconds(attr(node, "start")) - start,
    end: seconds(attr(node, "end")) - start,
  });
  const point = (node: Element) => ({
    x: Number(attr(node, "x")), z: Number(attr(node, "z")), rot: facing[attr(node, "faces")] ?? 0,
  });
  const furniture = Array.from(floor.querySelectorAll("item"), (item) => ({
    ...point(item), kind: attr(item, "kind"), label: attr(item, "label"),
    w: Number(attr(item, "width")), d: Number(attr(item, "depth")), tall: attr(item, "tall") === "true",
  }));
  const stations = new Map<string, Station>();
  for (const node of floor.querySelectorAll("station")) {
    const id = attr(node, "id");
    stations.set(id, { ...point(node), id, seat: attr(node, "kind") === "seat", name: attr(node, "name") });
  }
  const station = (id: string) => {
    const place = stations.get(id);
    if (!place) throw new Error("Unknown office station " + id);
    return place;
  };
  const scenes = new Map<string, Scene>();
  for (const node of root.querySelectorAll("scene")) {
    scenes.set(attr(node, "id"), {
      ...times(node), title: attr(node, "title"), remote: attr(node, "remote") === "true",
      people: Array.from(node.querySelectorAll("part"), (part) => attr(part, "person")),
    });
  }
  const parts: Part[] = Array.from(root.querySelectorAll("person"), (actor) => {
    const beats = Array.from(actor.querySelectorAll("beat, walk"), (node): Beat => {
      const { start, end } = times(node);
      if (node.tagName === "beat") {
        return { start, end, at: station(attr(node, "at")), action: attr(node, "action"),
          cue: attr(node, "cue"), copies: Number(attr(node, "copies")), scene: scenes.get(attr(node, "scene")) };
      }
      const from = station(attr(node, "from"));
      const at = station(attr(node, "to"));
      let length = 0;
      let previous: Point = from;
      const path = attr(node, "path").trim().split(/\s+/).map((pair) => {
        const [x, z] = pair.split(",").map(Number);
        length += Math.hypot(x - previous.x, z - previous.z);
        previous = { x, z };
        return { x, z, distance: length };
      });
      // Leave space for standing, turning, yielding in the aisle and sitting down.
      const depart = start + (from.seat ? 1.8 : 0.65) + Number(attr(node, "delay"));
      const arrive = end - (at.seat ? 1.8 : 0.65) - Number(attr(node, "reserve"));
      if (!length || arrive <= depart) throw new Error("Invalid office walk from " + from.id);
      return { start, end, at, action: "walk", cue: attr(node, "clip"),
        walk: { from, path, length, depart, arrive, carry: attr(node, "carry") } };
    });
    return { id: attr(actor, "id"), home: station(attr(actor, "home")), beats };
  });
  return { start, duration: times(root).end, width: Number(attr(floor, "width")), depth: Number(attr(floor, "depth")),
    furniture, stations, scenes: [...scenes.values()], parts };
}

/** Keep the agent labels and activity ordering. Fill pairs together on a sparsely occupied floor. */
export function castStory(story: Story, active: boolean[]) {
  const available = new Map(story.parts.map((part) => [part.id, part]));
  const desks = "ABCEIDFHKJG";
  const sofas = "LMNOPQ";
  const standing = "WUVTRSX";
  return active.flatMap((working, index) => {
    const order = working ? desks + sofas + standing : standing + sofas + desks;
    for (const id of order) {
      const part = available.get(id);
      if (!part) continue;
      available.delete(id);
      return [{ index, part }];
    }
    return [];
  });
}
