"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type * as ThreeTypes from "three";
import { CREW_LOOKS } from "@/components/agent-robots/crew-rig";
import { avatarFor } from "@/lib/agents/avatars";
import { agentPageHref } from "@/lib/header-nav";
import { CUBICLE, floorSize, layoutCubicles } from "./layout";

/** One agent in the office: it sits in its own cubicle. */
export type OfficeAgent = {
  id: string;
  name: string;
  username: string;
  avatar: string | null;
  status: "working" | "waiting" | "stuck" | "idle" | "offline";
  /** The agents bar's group (#1725): an active one sits at its desk, typing; an inactive one stands about. */
  group: "recent" | "week" | "inactive";
  /** What its status says, for the panel when you zoom in. */
  label: string;
};

const LABEL_TONE: Record<OfficeAgent["group"], string> = {
  recent: "bg-[#2f6690] text-white",
  week: "bg-[#d9ecf9] text-[#2f5675]",
  inactive: "bg-zk-chip text-zk-muted",
};

/** Wall height of a cubicle, in metres. */
const WALL = 1.5;
const HALF = CUBICLE / 2;
/** The isometric view: from the front right, above. */
const VIEW_DIR: [number, number, number] = [1, 0.95, 1];

/** "Kofi's Claude" is "Kofi". */
function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? name;
  return first.replace(/['’]s$/i, "") || first;
}

/** A canvas as a texture: white floor tiles with pale grout, or wood planks. */
function canvasTexture(THREE: typeof ThreeTypes, draw: (ctx: CanvasRenderingContext2D, size: number) => void, size = 64): ThreeTypes.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.NearestFilter;
  return texture;
}

/**
 * The 3D office (#1723): every agent's cubicle on a white tiled floor, each with its agent at work in it, drawn with
 * three.js in an isometric view. Clicking an agent (or its name) zooms into its cubicle, a little room of its own;
 * Back, or Escape, returns to the whole floor. With reduced motion nobody moves and the zoom is instant.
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

      let renderer: ThreeTypes.WebGLRenderer;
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
      scene.add(new THREE.HemisphereLight(0xffffff, 0xd8dee6, 2.4));
      const sun = new THREE.DirectionalLight(0xffffff, 1.6);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.bias = -0.0005;
      scene.add(sun, sun.target);

      // Shared shapes and paints: every cubicle is made of the same few.
      const geometries = new Map<string, ThreeTypes.BufferGeometry>();
      const materials = new Map<string, ThreeTypes.Material>();
      const boxGeometry = (w: number, h: number, d: number) => {
        const key = `b${w}:${h}:${d}`;
        let found = geometries.get(key);
        if (!found) geometries.set(key, (found = new THREE.BoxGeometry(w, h, d)));
        return found;
      };
      const cylinderGeometry = (top: number, bottom: number, h: number, sides = 12) => {
        const key = `c${top}:${bottom}:${h}:${sides}`;
        let found = geometries.get(key);
        if (!found) geometries.set(key, (found = new THREE.CylinderGeometry(top, bottom, h, sides)));
        return found;
      };
      const paint = (color: number, glow = false) => {
        const key = `${color}:${glow}`;
        let found = materials.get(key);
        if (!found) materials.set(key, (found = glow ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color })));
        return found;
      };
      const block = (parent: ThreeTypes.Object3D, size: [number, number, number], at: [number, number, number], color: number, glow = false) => {
        const mesh = new THREE.Mesh(boxGeometry(...size), paint(color, glow));
        mesh.position.set(...at);
        mesh.castShadow = !glow;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
      };

      // The floor: white tiles with pale grout, fading out at its edges so it blends into the page.
      const { width: floorW, depth: floorD } = floorSize(agents.length);
      const tiles = canvasTexture(THREE, (ctx, s) => {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, s, s);
        ctx.strokeStyle = "#e4e9ef";
        ctx.lineWidth = 2;
        ctx.strokeRect(0, 0, s, s);
      });
      tiles.magFilter = THREE.LinearFilter;
      tiles.repeat.set(floorW / 0.6, floorD / 0.6);
      const fade = canvasTexture(THREE, (ctx, s) => {
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, s, s);
        ctx.filter = `blur(${s / 12}px)`;
        ctx.fillStyle = "#fff";
        ctx.fillRect(s * 0.12, s * 0.12, s * 0.76, s * 0.76);
      }, 256);
      fade.wrapS = fade.wrapT = THREE.ClampToEdgeWrapping;
      fade.magFilter = THREE.LinearFilter;
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(floorW, floorD), new THREE.MeshBasicMaterial({ map: tiles, alphaMap: fade, transparent: true }));
      floor.rotation.x = -Math.PI / 2;
      scene.add(floor);
      const shade = new THREE.Mesh(new THREE.PlaneGeometry(floorW, floorD), new THREE.ShadowMaterial({ opacity: 0.12 }));
      shade.rotation.x = -Math.PI / 2;
      shade.position.y = 0.002;
      shade.receiveShadow = true;
      scene.add(shade);

      const planks = canvasTexture(THREE, (ctx, s) => {
        const rows = 8;
        for (let i = 0; i < rows; i++) {
          ctx.fillStyle = i % 2 ? "#f2cfa0" : "#f8ddb6";
          ctx.fillRect(0, (i * s) / rows, s, s / rows);
          ctx.fillStyle = "#e7bd8a";
          ctx.fillRect(((i * 37) % s), (i * s) / rows, 2, s / rows);
        }
      });
      const woodFloor = new THREE.MeshLambertMaterial({ map: planks });

      // What moves: each seated agent's arms type, each standing one sways.
      const movers: { arms: ThreeTypes.Object3D[]; body: ThreeTypes.Object3D; seated: boolean; phase: number }[] = [];
      const pickables: ThreeTypes.Object3D[] = [];
      const labelEls: HTMLElement[] = [];
      const spots = layoutCubicles(agents.length);

      agents.forEach((agent, index) => {
        const spot = spots[index]!;
        const pod = new THREE.Group();
        pod.position.set(spot.x, 0, spot.z);
        pod.userData.agentIndex = index;
        scene.add(pod);
        pickables.push(pod);
        const active = agent.group !== "inactive";

        // The room: a wood floor, a light back wall and a pale blue left wall, each capped in grey.
        const ground = new THREE.Mesh(boxGeometry(CUBICLE - 0.1, 0.03, CUBICLE - 0.1), woodFloor);
        ground.position.set(0.05, 0.015, 0.05);
        ground.receiveShadow = true;
        pod.add(ground);
        block(pod, [CUBICLE, WALL, 0.08], [0, WALL / 2, -HALF + 0.04], 0xf1f8fc);
        block(pod, [CUBICLE, 0.05, 0.1], [0, WALL + 0.025, -HALF + 0.04], 0x8d98a4);
        block(pod, [0.08, WALL, CUBICLE], [-HALF + 0.04, WALL / 2, 0], 0xc6d6ea);
        block(pod, [0.1, 0.05, CUBICLE], [-HALF + 0.04, WALL + 0.025, 0], 0x8d98a4);
        // A window in the left wall.
        block(pod, [0.03, 0.62, 0.92], [-HALF + 0.095, 0.98, 0.35], 0xffffff);
        block(pod, [0.035, 0.52, 0.38], [-HALF + 0.1, 0.98, 0.14], 0xa8e6f6, true);
        block(pod, [0.035, 0.52, 0.38], [-HALF + 0.1, 0.98, 0.56], 0xa8e6f6, true);
        // On the back wall: a calendar, a chart and a pinboard.
        block(pod, [0.3, 0.4, 0.02], [-0.55, 1.05, -HALF + 0.09], 0xffffff);
        block(pod, [0.26, 0.1, 0.022], [-0.55, 0.95, -HALF + 0.09], 0x6fcf6a);
        block(pod, [0.34, 0.24, 0.02], [0.05, 1.12, -HALF + 0.09], 0x35c6d0);
        block(pod, [0.28, 0.18, 0.022], [0.05, 1.12, -HALF + 0.092], 0x5b4fb8);
        block(pod, [0.3, 0.36, 0.02], [0.55, 1.08, -HALF + 0.09], 0xe0874a);
        // A bookshelf in the back left corner, with books on its shelves.
        const shelfX = -HALF + 0.38;
        const shelfZ = -HALF + 0.26;
        block(pod, [0.5, 1.25, 0.32], [shelfX, 0.625, shelfZ], 0x8a5a44);
        [0.42, 0.74, 1.04].forEach((y, shelf) => {
          block(pod, [0.44, 0.24, 0.02], [shelfX, y, shelfZ + 0.155], 0x5e3b2c);
          [0x3f6fd8, 0xe9edf2, 0xd84a4a, 0x4aa3d8].forEach((color, n) => {
            if ((n + shelf) % 4 !== 3) block(pod, [0.07, 0.2, 0.2], [shelfX - 0.15 + n * 0.1, y, shelfZ + 0.05], color);
          });
        });
        block(pod, [0.44, 0.3, 0.02], [shelfX, 0.17, shelfZ + 0.165], 0x9b6a52);
        // A plant at the front left.
        const pot = new THREE.Mesh(cylinderGeometry(0.13, 0.1, 0.22), paint(0x2ab0b0));
        pot.position.set(-HALF + 0.32, 0.11, HALF - 0.4);
        pot.castShadow = true;
        pod.add(pot);
        [-0.06, 0, 0.06].forEach((dx, n) => {
          const leaf = new THREE.Mesh(cylinderGeometry(0.005, 0.035, 0.5 + n * 0.08, 5), paint(0x3fae3f));
          leaf.position.set(pot.position.x + dx, 0.45 + n * 0.04, pot.position.z + (n - 1) * 0.03);
          leaf.rotation.z = dx * 3;
          leaf.castShadow = true;
          pod.add(leaf);
        });

        // The desk against the back wall, with its monitor, keyboard and mug.
        const deskX = 0.35;
        const deskZ = -HALF + 0.45;
        block(pod, [1.3, 0.05, 0.66], [deskX, 0.74, deskZ], 0xa8735b);
        for (const [dx, dz] of [[-0.6, -0.28], [0.6, -0.28], [-0.6, 0.28], [0.6, 0.28]] as const) block(pod, [0.06, 0.72, 0.06], [deskX + dx, 0.36, deskZ + dz], 0x7d523f);
        block(pod, [0.06, 0.16, 0.06], [deskX, 0.84, deskZ - 0.15], 0xcfd5db);
        block(pod, [0.62, 0.38, 0.04], [deskX, 1.1, deskZ - 0.16], 0x2b2f36);
        block(pod, [0.56, 0.32, 0.01], [deskX, 1.1, deskZ - 0.135], active ? 0x8fd0ff : 0x3d4554, active);
        block(pod, [0.42, 0.02, 0.14], [deskX, 0.775, deskZ + 0.08], 0xe9edf0);
        const mug = new THREE.Mesh(cylinderGeometry(0.04, 0.04, 0.09), paint(0xffffff));
        mug.position.set(deskX + 0.45, 0.81, deskZ + 0.05);
        pod.add(mug);

        // The chair, pulled up to the desk.
        const chairZ = deskZ + 0.62;
        block(pod, [0.46, 0.07, 0.44], [deskX, 0.47, chairZ], 0x353a42);
        block(pod, [0.44, 0.52, 0.06], [deskX, 0.8, chairZ + 0.22], 0x353a42);
        const pole = new THREE.Mesh(cylinderGeometry(0.025, 0.025, 0.4), paint(0x6b7280));
        pole.position.set(deskX, 0.24, chairZ);
        pod.add(pole);
        const base = new THREE.Mesh(cylinderGeometry(0.26, 0.26, 0.03, 5), paint(0x2a2e34));
        base.position.set(deskX, 0.04, chairZ);
        pod.add(base);

        // Its agent, dressed as its avatar: seated and typing when active, standing about when not.
        const c = CREW_LOOKS[avatarFor(agent.id, agent.avatar)].colours;
        const seated = active;
        const person = new THREE.Group();
        if (seated) person.position.set(deskX, 0, chairZ);
        else {
          person.position.set(0.55, 0, 0.75);
          // Turned to face you (the camera looks from the front right).
          person.rotation.y = -Math.PI * 0.75;
        }
        pod.add(person);
        const hip = seated ? 0.55 : 0.84;
        if (seated) {
          for (const side of [-1, 1]) {
            block(person, [0.13, 0.13, 0.42], [side * 0.08, hip, -0.17], c.trousers);
            block(person, [0.12, 0.46, 0.12], [side * 0.08, 0.3, -0.36], c.trousers);
            block(person, [0.13, 0.07, 0.2], [side * 0.08, 0.04, -0.4], c.shoe);
          }
        } else {
          for (const side of [-1, 1]) {
            block(person, [0.13, hip - 0.06, 0.14], [side * 0.08, (hip - 0.06) / 2 + 0.06, 0], c.trousers);
            block(person, [0.13, 0.07, 0.22], [side * 0.08, 0.035, -0.04], c.shoe);
          }
        }
        const body = new THREE.Group();
        body.position.y = hip;
        person.add(body);
        block(body, [0.38, 0.5, 0.22], [0, 0.27, 0], c.uniform);
        block(body, [0.2, 0.06, 0.225], [0, 0.49, 0], c.collar);
        block(body, [0.28, 0.28, 0.28], [0, 0.68, 0], c.skin);
        block(body, [0.3, 0.09, 0.3], [0, 0.85, 0], c.hair);
        block(body, [0.3, 0.24, 0.06], [0, 0.72, 0.13], c.hair);
        block(body, [0.04, 0.04, 0.01], [-0.06, 0.7, -0.142], c.eye);
        block(body, [0.04, 0.04, 0.01], [0.06, 0.7, -0.142], c.eye);
        const arms: ThreeTypes.Object3D[] = [];
        for (const side of [-1, 1]) {
          const shoulder = new THREE.Group();
          shoulder.position.set(side * 0.24, 0.46, 0);
          shoulder.rotation.x = seated ? 1.15 : 0.05;
          block(shoulder, [0.1, 0.4, 0.11], [0, -0.19, 0], c.sleeve);
          block(shoulder, [0.09, 0.08, 0.09], [0, -0.42, 0], c.skin);
          body.add(shoulder);
          arms.push(shoulder);
        }
        movers.push({ arms, body, seated, phase: index * 1.7 });

        // Its first name over its head; clicking it zooms in, as clicking the agent does.
        const tag = document.createElement("button");
        tag.type = "button";
        tag.textContent = firstName(agent.name);
        tag.title = `${agent.name}: ${agent.label}`;
        tag.className = `pointer-events-auto cursor-pointer whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold shadow-sm ${LABEL_TONE[agent.group]}`;
        tag.addEventListener("click", () => zoomRef.current(index));
        labelEls.push(tag);
        const label = new CSS2DObject(tag);
        label.position.set(person.position.x, (seated ? 1.55 : 1.85), person.position.z);
        pod.add(label);
      });

      // The camera: isometric, orthographic. The view is a target on the floor and how much of it fits in height.
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
      const dir = new THREE.Vector3(...VIEW_DIR).normalize();
      const view = { target: new THREE.Vector3(), height: 10 };
      const place = () => {
        const { clientWidth: w, clientHeight: h } = host;
        const aspect = w / Math.max(1, h);
        camera.position.copy(view.target).addScaledVector(dir, 60);
        camera.lookAt(view.target);
        camera.top = view.height / 2;
        camera.bottom = -view.height / 2;
        camera.left = (-view.height / 2) * aspect;
        camera.right = (view.height / 2) * aspect;
        camera.updateProjectionMatrix();
        sun.position.copy(view.target).add(new THREE.Vector3(-6, 14, 8));
        sun.target.position.copy(view.target);
        const s = view.height;
        Object.assign(sun.shadow.camera, { left: -s * 1.5, right: s * 1.5, top: s * 1.5, bottom: -s * 1.5, near: 0.5, far: 60 });
        sun.shadow.camera.updateProjectionMatrix();
      };
      // The whole floor, framed: the height that fits every cubicle's corners, walls included.
      const overview = () => {
        camera.position.copy(dir).multiplyScalar(60);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
        const inv = camera.matrixWorldInverse;
        let ex = 0;
        let ey = 0;
        const point = new THREE.Vector3();
        for (const spot of spots) {
          for (const [dx, dz] of [[-HALF, -HALF], [HALF, -HALF], [-HALF, HALF], [HALF, HALF]]) {
            for (const y of [0, WALL + 0.4]) {
              point.set(spot.x + dx, y, spot.z + dz).applyMatrix4(inv);
              ex = Math.max(ex, Math.abs(point.x));
              ey = Math.max(ey, Math.abs(point.y));
            }
          }
        }
        const aspect = host.clientWidth / Math.max(1, host.clientHeight);
        return { target: new THREE.Vector3(0, 0, 0), height: Math.max(ey * 2, (ex * 2) / aspect) * 1.12 };
      };

      let zoomed: number | null = null;
      let tween: { from: { target: ThreeTypes.Vector3; height: number }; to: { target: ThreeTypes.Vector3; height: number }; start: number } | null = null;
      const goTo = (to: { target: ThreeTypes.Vector3; height: number }) => {
        if (reduced) {
          view.target.copy(to.target);
          view.height = to.height;
          tween = null;
        } else tween = { from: { target: view.target.clone(), height: view.height }, to, start: performance.now() };
        wake();
      };
      zoomRef.current = (index) => {
        zoomed = index;
        setSelected(index);
        labelEls.forEach((el) => (el.style.visibility = index === null ? "visible" : "hidden"));
        // Zoomed in, its cubicle stands alone, a little room of its own; the others come back with the floor.
        pickables.forEach((pod, i) => (pod.visible = index === null || i === index));
        if (index === null) goTo(overview());
        else {
          const spot = spots[index]!;
          goTo({ target: new THREE.Vector3(spot.x, 0.6, spot.z), height: CUBICLE * 1.35 });
        }
      };

      // Clicking an agent's cubicle zooms in; the pointer shows a hand over one.
      const ray = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      const podAt = (event: PointerEvent | MouseEvent): number | null => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
        ray.setFromCamera(pointer, camera);
        const hit = ray.intersectObjects(pickables, true)[0];
        let node: ThreeTypes.Object3D | null = hit?.object ?? null;
        while (node && node.userData.agentIndex === undefined) node = node.parent;
        return node ? (node.userData.agentIndex as number) : null;
      };
      const onClick = (event: MouseEvent) => {
        const index = podAt(event);
        if (index !== null && index !== zoomed) zoomRef.current(index);
      };
      const onMove = (event: PointerEvent) => {
        renderer.domElement.style.cursor = zoomed === null && podAt(event) !== null ? "pointer" : "";
      };
      renderer.domElement.addEventListener("click", onClick);
      renderer.domElement.addEventListener("pointermove", onMove);

      const size = () => {
        const { clientWidth: w, clientHeight: h } = host;
        renderer.setSize(w, h, false);
        labels.setSize(w, h);
        if (zoomed === null && !tween) Object.assign(view, overview());
        place();
        wake();
      };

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
            if (m.seated) m.arms.forEach((arm, i) => (arm.rotation.x = 1.15 + Math.sin(s * 9 + m.phase + i * Math.PI) * 0.06));
            else m.body.rotation.z = Math.sin(s * 1.3 + m.phase) * 0.03;
          }
        }
        renderer.render(scene, camera);
        labels.render(scene, camera);
        if (onScreen && (!reduced || tween)) frame = requestAnimationFrame(draw);
      };
      const wake = () => {
        if (!frame) frame = requestAnimationFrame(draw);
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
        geometries.forEach((g) => g.dispose());
        materials.forEach((m) => m.dispose());
        [tiles, fade, planks].forEach((t) => t.dispose());
        woodFloor.dispose();
        (floor.material as ThreeTypes.Material).dispose();
        (shade.material as ThreeTypes.Material).dispose();
        floor.geometry.dispose();
        shade.geometry.dispose();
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

  // Escape leaves a cubicle.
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
    <section aria-label="The office: every agent at its desk" className="relative h-[420px] w-full overflow-hidden">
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
      ) : (
        <p className="pointer-events-none absolute left-3 top-3 m-0 text-xs text-zk-muted">Click an agent to step into its cubicle.</p>
      )}
    </section>
  );
}
