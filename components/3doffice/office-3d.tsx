"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type * as T from "three";
import { CREW_LOOKS } from "@/components/agent-robots/crew-rig";
import { blendPose, CREW_ANIMATIONS, CREW_GESTURES, CREW_IDLES, CREW_TALKS, type CrewAnimationName } from "@/components/agent-robots/crew-animations";
import { avatarFor } from "@/lib/agents/avatars";
import { agentPageHref } from "@/lib/header-nav";
import { bin, bookshelf, cabinet, chair, chance, coffeeTable, copier, desk, DESK_SEAT_Z, makeKit, partition, person, rug, sofa, SOFA_SEAT_Y, setPose, SOFA_SEATS, tree, windowPane, type Person } from "./furniture";
import { DESKS, PARTITIONS, placeAgents, PROPS, ROOM_D, ROOM_W, SOFAS, STANDS, WALL_H, WINDOWS_BACK_LEFT, WINDOWS_BACK_RIGHT } from "./layout";

/** Someone in the office and what they are playing: their moves in turn, which one, since when (seconds; none until it is first drawn), how far into its first move it starts, and the pose the last one ended in. */
type Mover = Person & { plays: CrewAnimationName[]; at: number; since: number | null; lead: number; last: ReturnType<(typeof CREW_ANIMATIONS)[CrewAnimationName]["pose"]> | null };
/** Seconds one move takes to ease into the next. */
const BLEND = 0.4;
const pickFrom = <V,>(list: readonly V[], seed: number): V => list[Math.floor(chance(seed) * list.length) % list.length] as V;

/** One agent in the office. */
export type OfficeAgent = {
  id: string;
  name: string;
  username: string;
  avatar: string | null;
  status: "working" | "waiting" | "stuck" | "idle" | "offline";
  /** The agents bar's group (#1725): an active one works at a desk; an inactive one stands about or sits on a sofa. */
  group: "recent" | "week" | "inactive";
  /** What its status says, for the panel when you zoom in. */
  label: string;
};

const LABEL_TONE: Record<OfficeAgent["group"], string> = {
  recent: "bg-[#2f6690] text-white",
  week: "bg-[#d9ecf9] text-[#2f5675]",
  inactive: "bg-white text-zk-muted",
};

/** The isometric view: from the front, above, at the classic 35 degrees. */
const VIEW_DIR: [number, number, number] = [1, 0.816, 1];
/** How far past the room the floor runs before it has faded into the page. */
const FLOOR_FADE = 5;
/** A floor tile's side, in metres. */
const TILE = 1;

/** "Kofi's Claude" is "Kofi". */
function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? name;
  return first.replace(/['’]s$/i, "") || first;
}

/**
 * The 3D office (#1723): one open floor of big white tiles, the building's walls and windows along its two far sides,
 * and desks in uneven clusters with a few low partitions between them, drawn with three.js in an isometric view.
 * Active agents work at the desks; inactive ones stand about or sit on the sofas. The office has room for a couple of
 * dozen; the rest are in the list under it. Clicking an agent glides in on it; Back, or Escape, returns to the floor.
 * With reduced motion nobody moves and the zoom is instant.
 */
export function Office3D({ agents }: { agents: OfficeAgent[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const zoomRef = useRef<(index: number | null) => void>(() => {});
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const host = box.current;
    if (!host || agents.length === 0) return;
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      const THREE = await import("three");
      const { CSS2DRenderer, CSS2DObject } = await import("three/examples/jsm/renderers/CSS2DRenderer.js");
      if (disposed) return;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      let renderer: T.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      } catch {
        setFailed(true);
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.domElement.className = "block h-full w-full";
      host.appendChild(renderer.domElement);
      const labels = new CSS2DRenderer();
      labels.domElement.className = "pointer-events-none absolute inset-0";
      host.appendChild(labels.domElement);

      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0xd8dcec, 2.3));
      const sun = new THREE.DirectionalLight(0xffffff, 1.5);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.bias = -0.0006;
      sun.position.set(5, 16, 9);
      Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 1, far: 50 });
      scene.add(sun, sun.target);

      const kit = makeKit(THREE);
      const { block } = kit;
      // Everything is placed in the room's own measures (layout.ts); the room is centred on the scene.
      const room = new THREE.Group();
      room.position.set(-ROOM_W / 2, 0, -ROOM_D / 2);
      scene.add(room);
      const put = (thing: T.Object3D, x: number, z: number, rot = 0) => {
        thing.position.set(x, 0, z);
        thing.rotation.y = rot;
        room.add(thing);
        return thing;
      };

      // The floor: big white tiles with lilac grout, from the walls out past the room, fading into the page.
      const floorW = ROOM_W + FLOOR_FADE;
      const floorD = ROOM_D + FLOOR_FADE;
      const tileCanvas = document.createElement("canvas");
      tileCanvas.width = tileCanvas.height = 128;
      const tileCtx = tileCanvas.getContext("2d");
      if (tileCtx) {
        tileCtx.fillStyle = "#cfd5ee";
        tileCtx.fillRect(0, 0, 128, 128);
        tileCtx.fillStyle = "#ffffff";
        tileCtx.fillRect(2, 2, 124, 124);
        // A faint sheen across each tile, as polished tiles have.
        const sheen = tileCtx.createLinearGradient(0, 0, 128, 128);
        sheen.addColorStop(0, "rgba(214,220,244,0.0)");
        sheen.addColorStop(1, "rgba(214,220,244,0.28)");
        tileCtx.fillStyle = sheen;
        tileCtx.fillRect(2, 2, 124, 124);
      }
      const tiles = new THREE.CanvasTexture(tileCanvas);
      tiles.colorSpace = THREE.SRGBColorSpace;
      tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
      tiles.anisotropy = renderer.capabilities.getMaxAnisotropy();
      tiles.repeat.set(floorW / TILE, floorD / TILE);
      // Solid under the room; clear at the far edges of the run-off (the canvas's right is +x, its bottom +z).
      const fadeCanvas = document.createElement("canvas");
      fadeCanvas.width = fadeCanvas.height = 128;
      const fadeCtx = fadeCanvas.getContext("2d");
      if (fadeCtx) {
        const image = fadeCtx.createImageData(128, 128);
        const edge = (t: number, solid: number) => 1 - Math.min(1, Math.max(0, (t - solid) / (1 - solid))) ** 1.5;
        for (let y = 0; y < 128; y++) {
          for (let x = 0; x < 128; x++) {
            const a = Math.min(edge(x / 127, ROOM_W / floorW), edge(y / 127, ROOM_D / floorD)) * 255;
            image.data.set([a, a, a, 255], (y * 128 + x) * 4);
          }
        }
        fadeCtx.putImageData(image, 0, 0);
      }
      const fade = new THREE.CanvasTexture(fadeCanvas);
      const floorShape = new THREE.PlaneGeometry(floorW, floorD);
      const floorPaint = new THREE.MeshBasicMaterial({ map: tiles, alphaMap: fade, transparent: true });
      const floor = new THREE.Mesh(floorShape, floorPaint);
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(floorW / 2, 0, floorD / 2);
      room.add(floor);
      const shadePaint = new THREE.ShadowMaterial({ opacity: 0.13 });
      const shade = new THREE.Mesh(floorShape, shadePaint);
      shade.rotation.x = -Math.PI / 2;
      shade.position.set(floorW / 2, 0.003, floorD / 2);
      shade.receiveShadow = true;
      room.add(shade);

      // The building's walls along the two far sides, with a blue skirting and big windows over white sills.
      const WALL = 0xe7e7f1;
      block(room, [ROOM_W + 0.2, WALL_H, 0.2], [ROOM_W / 2 - 0.1, WALL_H / 2, -0.1], WALL);
      block(room, [0.2, WALL_H, ROOM_D], [-0.1, WALL_H / 2, ROOM_D / 2], WALL);
      block(room, [ROOM_W, 0.14, 0.03], [ROOM_W / 2, 0.07, 0.015], 0x6f93dd);
      block(room, [0.03, 0.14, ROOM_D], [0.015, 0.07, ROOM_D / 2], 0x6f93dd);
      for (const x of WINDOWS_BACK_RIGHT) put(windowPane(kit), x, 0);
      for (const z of WINDOWS_BACK_LEFT) put(windowPane(kit), 0, z, Math.PI / 2);
      // By the corner: a light switch and a socket, as walls have.
      block(room, [0.09, 0.12, 0.015], [3.4, 1.25, 0.012], 0xffffff);
      block(room, [0.03, 0.05, 0.02], [3.4, 1.25, 0.016], 0xd9dde8);
      block(room, [0.1, 0.1, 0.015], [10.3, 0.3, 0.012], 0xffffff);
      block(room, [0.015, 0.1, 0.1], [0.012, 0.3, 9.4], 0xffffff);
      // On the walls between the windows: a notice, a poster and a framed picture.
      block(room, [0.5, 0.66, 0.02], [1.3, 1.7, 0.02], 0xffffff);
      block(room, [0.4, 0.3, 0.022], [1.3, 1.8, 0.022], 0x4aa3d8);
      block(room, [0.5, 0.7, 0.02], [13.0, 1.75, 0.02], 0xffffff);
      block(room, [0.3, 0.3, 0.022], [13.0, 1.9, 0.022], 0x3f9e6a);
      block(room, [0.02, 0.5, 0.6], [0.02, 1.7, 8.0], 0xb9824a);
      block(room, [0.022, 0.4, 0.5], [0.022, 1.7, 8.0], 0x9b6fd0);

      // Partitions: a few low runs between some desks, and the taller ones round the lounge.
      PARTITIONS.forEach((run, i) => {
        const alongX = run.from[1] === run.to[1];
        const length = alongX ? run.to[0] - run.from[0] : run.to[1] - run.from[1];
        put(partition(kit, length, Boolean(run.tall), i * 13 + 2), run.from[0], run.from[1], alongX ? 0 : -Math.PI / 2);
      });

      PROPS.forEach((prop, i) => {
        if (prop.kind === "rug") put(rug(kit, prop.w, prop.d), prop.x, prop.z);
        else if (prop.kind === "bookshelf") put(bookshelf(kit, i * 17 + 3), prop.x, prop.z, prop.rot);
        else if (prop.kind === "tree") put(tree(kit, i), prop.x, prop.z);
        else if (prop.kind === "bin") put(bin(kit), prop.x, prop.z);
        else if (prop.kind === "copier") put(copier(kit), prop.x, prop.z, prop.rot);
        else if (prop.kind === "cabinet") put(cabinet(kit, i), prop.x, prop.z, prop.rot);
        else if (prop.kind === "table") put(coffeeTable(kit), prop.x, prop.z);
        else if (prop.kind === "spareChair") {
          // A chair nobody sits on, with a box left on it.
          const spare = put(chair(kit, true), prop.x, prop.z, prop.rot);
          block(spare, [0.34, 0.2, 0.3], [0, 0.59, 0], 0xd9a45a);
        }
      });

      // The agents: who is where (layout.ts), each dressed as its avatar.
      const places = placeAgents(agents.map((agent) => agent.group !== "inactive"));
      const movers: Mover[] = [];
      const pickables: T.Object3D[] = [];
      const targets = new Map<number, T.Vector3>();
      const seat = (index: number, pose: Person["pose"], seatY?: number) => {
        const agent = agents[index]!;
        // Its face, hair and clothes are its own: always the same for the same agent.
        const seed = [...agent.id].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 9973, 7);
        const made = person(kit, CREW_LOOKS[avatarFor(agent.id, agent.avatar)].colours, pose, seed, seatY);
        made.group.userData.agentIndex = index;
        pickables.push(made.group);
        // What it does: at a desk it types; standing it passes the time, its own few moves in its own order.
        const plays: CrewAnimationName[] =
          pose === "desk" ? ["type"] : pose === "stand" ? ["idle", pickFrom(CREW_IDLES, seed + 11), "idle", pickFrom([...CREW_TALKS, ...CREW_GESTURES], seed + 12), pickFrom(CREW_IDLES, seed + 13)] : [];
        const mover: Mover = { ...made, plays, at: 0, since: null, lead: chance(seed + 14) * 4, last: null };
        if (plays[0]) setPose(made, CREW_ANIMATIONS[plays[0]].pose(0));
        movers.push(mover);
        // Its first name over its head; clicking it glides in, as clicking the agent does.
        const tag = document.createElement("button");
        tag.type = "button";
        tag.textContent = firstName(agent.name);
        tag.title = `${agent.name}: ${agent.label}`;
        tag.className = `pointer-events-auto cursor-pointer whitespace-nowrap rounded-full px-1.5 py-px text-[10px] font-bold shadow-sm ${LABEL_TONE[agent.group]}`;
        tag.addEventListener("click", () => zoomRef.current(index));
        const label = new CSS2DObject(tag);
        label.position.set(0, pose === "stand" ? 1.98 : 1.62, 0);
        made.group.add(label);
        return made.group;
      };
      const at = (kind: "desk" | "sofa" | "stand", n: number, seatN = 0) =>
        places.findIndex((place) => place?.kind === kind && (kind === "desk" ? (place as { desk: number }).desk === n : kind === "stand" ? (place as { stand: number }).stand === n : (place as { sofa: number; seat: number }).sofa === n && (place as { seat: number }).seat === seatN));

      DESKS.forEach((spot, i) => {
        const who = at("desk", i);
        const station = new THREE.Group();
        station.add(desk(kit, { drawers: spot.drawers, seed: i * 7 + 1, on: who >= 0 && agents[who]!.group !== "inactive" }));
        const seatChair = chair(kit, chance(i + 40) > 0.4);
        seatChair.position.z = DESK_SEAT_Z;
        // An empty chair is left turned a little, as someone left it.
        if (who < 0) seatChair.rotation.y = (chance(i + 50) - 0.5) * 1.6;
        station.add(seatChair);
        if (who >= 0) {
          const sitter = seat(who, "desk");
          sitter.position.z = DESK_SEAT_Z;
          station.add(sitter);
        }
        put(station, spot.x, spot.z, spot.rot);
      });
      SOFAS.forEach((spot, i) => {
        const couch = sofa(kit);
        SOFA_SEATS.forEach(([sx, sz], n) => {
          const who = at("sofa", i, n);
          if (who < 0) {
            // Nobody here: an orange cushion instead.
            if (n === 1) block(couch, [0.42, 0.14, 0.4], [sx, 0.53, sz], 0xf09a3a);
            return;
          }
          const sitter = seat(who, "sofa", SOFA_SEAT_Y);
          sitter.position.set(sx, 0, sz);
          sitter.rotation.y = Math.PI;
          couch.add(sitter);
        });
        put(couch, spot.x, spot.z, spot.rot);
      });
      STANDS.forEach((spot, i) => {
        const who = at("stand", i);
        if (who >= 0) put(seat(who, "stand"), spot.x, spot.z, spot.rot);
      });
      scene.updateMatrixWorld(true);
      for (const group of pickables) targets.set(group.userData.agentIndex as number, group.getWorldPosition(new THREE.Vector3()).setY(0.8));

      // The camera: isometric, orthographic. The view is a target and how much fits in height.
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
      const dir = new THREE.Vector3(...VIEW_DIR).normalize();
      const view = { target: new THREE.Vector3(), height: 10 };
      const place = () => {
        const aspect = host.clientWidth / Math.max(1, host.clientHeight);
        camera.position.copy(view.target).addScaledVector(dir, 60);
        camera.lookAt(view.target);
        camera.top = view.height / 2;
        camera.bottom = -view.height / 2;
        camera.left = (-view.height / 2) * aspect;
        camera.right = (view.height / 2) * aspect;
        camera.updateProjectionMatrix();
      };
      // The whole room, framed and centred: the box that holds its floor and walls, as the camera sees it.
      const overview = () => {
        camera.position.copy(dir).multiplyScalar(60);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
        const inv = camera.matrixWorldInverse;
        const lo = new THREE.Vector2(Infinity, Infinity);
        const hi = new THREE.Vector2(-Infinity, -Infinity);
        const point = new THREE.Vector3();
        for (const x of [0, ROOM_W]) {
          for (const z of [0, ROOM_D]) {
            for (const y of [0, x === 0 || z === 0 ? WALL_H : 1.9]) {
              point.set(x - ROOM_W / 2, y, z - ROOM_D / 2).applyMatrix4(inv);
              lo.min(new THREE.Vector2(point.x, point.y));
              hi.max(new THREE.Vector2(point.x, point.y));
            }
          }
        }
        const aspect = host.clientWidth / Math.max(1, host.clientHeight);
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
        const target = new THREE.Vector3().addScaledVector(right, (lo.x + hi.x) / 2).addScaledVector(up, (lo.y + hi.y) / 2);
        return { target, height: Math.max(hi.y - lo.y, (hi.x - lo.x) / aspect) * 1.06 };
      };

      let zoomed: number | null = null;
      let tween: { from: { target: T.Vector3; height: number }; to: { target: T.Vector3; height: number }; start: number } | null = null;
      const goTo = (to: { target: T.Vector3; height: number }) => {
        if (reduced) {
          view.target.copy(to.target);
          view.height = to.height;
          tween = null;
        } else tween = { from: { target: view.target.clone(), height: view.height }, to, start: performance.now() };
        wake();
      };
      zoomRef.current = (index) => {
        const target = index === null ? null : targets.get(index);
        zoomed = target ? index : null;
        setSelected(zoomed);
        goTo(target ? { target, height: 5.2 } : overview());
      };

      // Clicking an agent glides in on it; the pointer shows a hand over one.
      const ray = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      const agentAt = (event: MouseEvent): number | null => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
        ray.setFromCamera(pointer, camera);
        let node: T.Object3D | null = ray.intersectObjects(pickables, true)[0]?.object ?? null;
        while (node && node.userData.agentIndex === undefined) node = node.parent;
        return node ? (node.userData.agentIndex as number) : null;
      };
      const onClick = (event: MouseEvent) => {
        const index = agentAt(event);
        if (index !== null && index !== zoomed) zoomRef.current(index);
      };
      const onMove = (event: PointerEvent) => {
        renderer.domElement.style.cursor = agentAt(event) !== null ? "pointer" : "";
      };
      renderer.domElement.addEventListener("click", onClick);
      renderer.domElement.addEventListener("pointermove", onMove);

      // Drawn every frame while someone moves or the camera glides and the office is on screen; else only on change.
      let frame = 0;
      let onScreen = true;
      const draw = (now: number) => {
        frame = 0;
        if (tween) {
          const t = Math.min(1, (now - tween.start) / 650);
          const e = 1 - Math.pow(1 - t, 3);
          view.target.lerpVectors(tween.from.target, tween.to.target, e);
          view.height = tween.from.height + (tween.to.height - tween.from.height) * e;
          if (t >= 1) tween = null;
        }
        place();
        if (!reduced) {
          const s = now / 1000;
          for (const m of movers) {
            const name = m.plays[m.at];
            if (!name) continue;
            // Each starts a little way into its first move, so they are not all in step.
            m.since ??= s - m.lead;
            let playing = CREW_ANIMATIONS[name];
            // Its move has run its length: on to its next one.
            if (m.plays.length > 1 && s - m.since >= playing.cycle) {
              m.last = playing.pose(playing.cycle);
              m.at = (m.at + 1) % m.plays.length;
              m.since = s;
              playing = CREW_ANIMATIONS[m.plays[m.at]!];
            }
            const t = (s - m.since) % playing.cycle;
            const pose = playing.pose(t);
            // The first moments of a move ease out of where the last one ended.
            setPose(m, m.last && s - m.since < BLEND ? blendPose(m.last, pose, (s - m.since) / BLEND) : pose);
          }
        }
        renderer.render(scene, camera);
        labels.render(scene, camera);
        if (onScreen && (!reduced || tween)) frame = requestAnimationFrame(draw);
      };
      const wake = () => {
        if (!frame) frame = requestAnimationFrame(draw);
      };
      const size = () => {
        renderer.setSize(host.clientWidth, host.clientHeight, false);
        labels.setSize(host.clientWidth, host.clientHeight);
        if (zoomed === null && !tween) Object.assign(view, overview());
        place();
        wake();
      };
      const resize = new ResizeObserver(size);
      resize.observe(host);
      const visible = new IntersectionObserver(([entry]) => {
        onScreen = Boolean(entry?.isIntersecting);
        if (onScreen) wake();
      });
      visible.observe(host);
      size();

      cleanup = () => {
        cancelAnimationFrame(frame);
        resize.disconnect();
        visible.disconnect();
        renderer.domElement.removeEventListener("click", onClick);
        renderer.domElement.removeEventListener("pointermove", onMove);
        kit.dispose();
        [tiles, fade].forEach((texture) => texture.dispose());
        floorShape.dispose();
        floorPaint.dispose();
        shadePaint.dispose();
        renderer.dispose();
        renderer.domElement.remove();
        labels.domElement.remove();
      };
    })().catch((error) => {
      console.error("[3doffice] the office could not be drawn", error);
      setFailed(true);
    });

    return () => {
      disposed = true;
      cleanup();
    };
  }, [agents]);

  // Escape leaves the close view.
  useEffect(() => {
    if (selected === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") zoomRef.current(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  if (agents.length === 0 || failed) return null;
  const agent = selected !== null ? agents[selected] : null;
  return (
    <section aria-label="The office: agents at their desks" className="relative h-[560px] w-full overflow-hidden">
      <div ref={box} className="absolute inset-0" />
      {agent ? (
        <div className="absolute left-3 top-3 flex items-center gap-3 rounded-xl border border-zk-border bg-zk-surface/95 px-3 py-2 shadow-sm">
          <div className="leading-tight">
            <p className="m-0 text-sm font-bold text-zk-text">{agent.name}</p>
            <p className="m-0 text-xs text-zk-muted">{agent.label}</p>
          </div>
          <Link href={agentPageHref(agent.username)} className="text-xs font-bold text-zk-accent underline">Open its page</Link>
          <button type="button" onClick={() => zoomRef.current(null)} className="rounded-lg border border-zk-border px-2 py-1 text-xs font-bold text-zk-text2 hover:bg-zk-chip">
            Back to the office
          </button>
        </div>
      ) : null}
    </section>
  );
}
