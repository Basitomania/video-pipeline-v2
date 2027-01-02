import { useEffect, useRef, useState } from "react";
import { AbsoluteFill, OffthreadVideo, continueRender, delayRender } from "remotion";
import * as THREE from "three";
import type { Scene3DSpec } from "../types";
import { GOLD, MONO, SANS, clamp, ease } from "../theme";
import { H, SAFE_TOP, TALL, W, fs } from "../size";
import { Shade } from "./Tall";

// Illustrative 3D reconstructions in the "architect's model" style: simple shapes, faceless mannequin figures,
// warm low light, haze and grain, the camera always moving. The sets (tools/render3d/clips.mjs lists them all):
//   study    a lamp-lit desk at night (optionally two figures signing; optionally a real page lying on the desk)
//   warship  white-hulled gunboats of c. 1900 on a hazy sea at low sun
//   chamber  a legislative chamber: tiers of seated figures around a rostrum
// Any text on a shot comes from the narration. No shot is labelled a reconstruction: faceless figures say it, and so does the
// video's description (tools/package.mjs). Only a town says that its streets are today's.

const SUIT = "#2b2926", SKIN = "#cdb8a0";

// ---------------------------------------------------------------- shared pieces
const lambert = (color: string, extra: Partial<THREE.MeshLambertMaterialParameters> = {}) => new THREE.MeshLambertMaterial({ color, ...extra });
function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}
// A faceless mannequin, about 1.75 m, facing +z. Seated: on a 0.48 m seat, forearms forward as if on a desk.
function person(pose: "stand" | "sit", suit = SUIT) {
  const g = new THREE.Group(), cloth = lambert(suit), skin = lambert(SKIN);
  const limb = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 8);
  if (pose === "stand") {
    g.add(mesh(new THREE.SphereGeometry(0.11, 16, 12), skin, 0, 1.64, 0));
    g.add(mesh(limb(0.17, 0.42), cloth, 0, 1.2, 0));
    g.add(mesh(limb(0.075, 0.72), cloth, -0.09, 0.45, 0), mesh(limb(0.075, 0.72), cloth, 0.09, 0.45, 0));
    g.add(mesh(limb(0.055, 0.5), cloth, -0.25, 1.15, 0), mesh(limb(0.055, 0.5), cloth, 0.25, 1.15, 0));
  } else {
    g.add(mesh(new THREE.SphereGeometry(0.11, 16, 12), skin, 0, 1.36, 0.02));
    g.add(mesh(limb(0.17, 0.4), cloth, 0, 0.95, 0));
    for (const s of [-1, 1]) {
      const thigh = mesh(limb(0.075, 0.36), cloth, 0.1 * s, 0.53, 0.2); thigh.rotation.x = Math.PI / 2; g.add(thigh);
      g.add(mesh(limb(0.068, 0.36), cloth, 0.1 * s, 0.26, 0.4));
      const arm = mesh(limb(0.05, 0.36), cloth, 0.2 * s, 0.93, 0.22); arm.rotation.x = Math.PI / 2.15; g.add(arm);
    }
  }
  return g;
}
function chair(wood: THREE.Material) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.5, 0.06, 0.5), wood, 0, 0.46, 0));
  g.add(mesh(new THREE.BoxGeometry(0.5, 0.55, 0.06), wood, 0, 0.75, -0.24));
  for (const [x, z] of [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]]) g.add(mesh(new THREE.BoxGeometry(0.05, 0.46, 0.05), wood, x, 0.23, z));
  return g;
}

type Rig = { scene: THREE.Scene; from: [THREE.Vector3, THREE.Vector3]; to: [THREE.Vector3, THREE.Vector3]; fog: [number, number]; tick?: (t: number) => void };

// ---------------------------------------------------------------- study
function study(spec: Scene3DSpec, paper: THREE.Texture | null): Rig {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0b0908");
  const wood = lambert("#5a3b25"), dark = lambert("#2a2019");
  scene.add(mesh(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), lambert("#2e2219")));
  const wall = mesh(new THREE.PlaneGeometry(30, 8), lambert("#241f1b"), 0, 4, -3.2); scene.add(wall);
  scene.add(mesh(new THREE.BoxGeometry(30, 1.1, 0.06), lambert("#3a2a1d"), 0, 0.55, -3.15));
  // Desk: top, green leather, two pedestals.
  scene.add(mesh(new THREE.BoxGeometry(1.9, 0.06, 1.0), wood, 0, 0.77, 0));
  scene.add(mesh(new THREE.BoxGeometry(1.55, 0.005, 0.7), lambert("#2f4634"), 0, 0.803, 0));
  for (const x of [-0.7, 0.7]) scene.add(mesh(new THREE.BoxGeometry(0.45, 0.74, 0.9), dark, x, 0.37, 0));
  // Papers, one of them the real page when given.
  const sheet = (w: number, h: number, x: number, z: number, r: number, tex?: THREE.Texture | null) => {
    const m = mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), tex ? new THREE.MeshLambertMaterial({ map: tex }) : lambert("#e6dcc4"), x, 0.81, z);
    m.rotation.y = r; return m;
  };
  scene.add(sheet(0.3, 0.42, -0.42, 0.08, 0.25), sheet(0.3, 0.42, 0.45, -0.05, -0.18));
  const pageW = paper ? 0.5 : 0.32, pageH = paper ? 0.5 * ((paper.image as HTMLImageElement).height / (paper.image as HTMLImageElement).width) : 0.44;
  scene.add(sheet(pageW, pageH, 0.02, 0.06, 0.05, paper));
  // Brass lamp with a green shade, its light the main source.
  const brass = lambert("#9a7a3c");
  scene.add(mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.03, 20), brass, -0.62, 0.815, -0.3));
  scene.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.38, 8), brass, -0.62, 1.0, -0.3));
  scene.add(mesh(new THREE.CylinderGeometry(0.07, 0.16, 0.12, 24, 1, true), new THREE.MeshLambertMaterial({ color: "#2d5a3a", side: THREE.DoubleSide, emissive: "#0d2a16" }), -0.62, 1.18, -0.3));
  scene.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 12), lambert("#1c1a18"), 0.6, 0.83, 0.25)); // inkwell
  const lamp = new THREE.SpotLight("#ffcf8f", 30, 6, Math.PI / 3.2, 0.55, 1.6);
  lamp.position.set(-0.62, 1.14, -0.3); lamp.target.position.set(0, 0.8, 0.1);
  lamp.castShadow = true; lamp.shadow.mapSize.set(2048, 2048); lamp.shadow.bias = -0.0004;
  scene.add(lamp, lamp.target, new THREE.PointLight("#ffb86b", 1.4, 5, 2).translateX(-0.62).translateY(1.15).translateZ(-0.3));
  scene.add(new THREE.HemisphereLight("#6a5848", "#0a0806", 0.6));
  const fill = new THREE.DirectionalLight("#c9a27a", 0.45); fill.position.set(3, 3, 4); scene.add(fill);
  if (spec.people) {
    for (const [z, ry] of [[-0.85, 0], [0.85, Math.PI]] as const) {
      const c = chair(wood); c.position.set(0, 0, z); c.rotation.y = ry; scene.add(c);
      const p = person("sit"); p.position.set(0, 0, z + (ry ? -0.08 : 0.08)); p.rotation.y = ry; scene.add(p);
    }
  }
  const close = spec.shot === "page";
  return {
    scene, fog: close ? [2, 7] : [4, 12],
    from: close ? [new THREE.Vector3(0.55, 1.55, 0.95), new THREE.Vector3(0.02, 0.8, 0.06)] : [new THREE.Vector3(4.2, 3.2, 1.6), new THREE.Vector3(0, 0.8, 0)],
    to: close ? [new THREE.Vector3(0.2, 1.12, 0.42), new THREE.Vector3(0.02, 0.8, 0.04)] : [new THREE.Vector3(3.1, 2.5, 0.9), new THREE.Vector3(0, 0.82, 0)],
  };
}

// ---------------------------------------------------------------- warship
function seaNormals() {
  const n = 256, c = document.createElement("canvas"); c.width = c.height = n;
  const g = c.getContext("2d")!, img = g.createImageData(n, n);
  let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  // Integer wave numbers along x and y, so the texture tiles without a seam.
  const waves = Array.from({ length: 8 }, () => [1 + Math.floor(rnd() * 7), Math.floor(rnd() * 9) - 4, rnd() * 6.28]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let dx = 0, dy = 0;
    for (const [kx, ky, p] of waves) { const ph = (2 * Math.PI * (kx * x + ky * y)) / n + p, m = Math.hypot(kx, ky); dx += (kx / m) * Math.cos(ph); dy += (ky / m) * Math.cos(ph); }
    const i = (y * n + x) * 4;
    img.data[i] = 128 + dx * 18; img.data[i + 1] = 128 + dy * 18; img.data[i + 2] = 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(160, 160); t.anisotropy = 8;
  return t;
}
// A gunboat of about 1900: white hull, buff funnel and masts, about 70 m long, bow towards +x.
function gunboat() {
  const g = new THREE.Group(), white = lambert("#d9d4c6"), buff = lambert("#c4a067"), black = lambert("#22211f");
  const hull = new THREE.Shape([new THREE.Vector2(-35, -5), new THREE.Vector2(24, -5), new THREE.Vector2(36, 0), new THREE.Vector2(24, 5), new THREE.Vector2(-35, 5)]);
  const hg = new THREE.ExtrudeGeometry(hull, { depth: 6, bevelEnabled: false }); hg.rotateX(-Math.PI / 2); hg.translate(0, -2.5, 0);
  g.add(mesh(hg, white));
  g.add(mesh(new THREE.BoxGeometry(70, 0.6, 10.2), black, -0.5, -2.2, 0));  // waterline band
  const deckShape = new THREE.Shape([new THREE.Vector2(-34.5, -4.6), new THREE.Vector2(23.8, -4.6), new THREE.Vector2(35, 0), new THREE.Vector2(23.8, 4.6), new THREE.Vector2(-34.5, 4.6)]);
  const dg = new THREE.ExtrudeGeometry(deckShape, { depth: 0.2, bevelEnabled: false }); dg.rotateX(-Math.PI / 2); dg.translate(0, 3.5, 0);
  g.add(mesh(dg, lambert("#a88b64")));                                       // wooden deck
  g.add(mesh(new THREE.BoxGeometry(56, 0.9, 0.12), white, -6, 4.1, 4.9), mesh(new THREE.BoxGeometry(56, 0.9, 0.12), white, -6, 4.1, -4.9)); // bulwarks
  g.add(mesh(new THREE.BoxGeometry(8, 2, 5.5), white, -20, 4.6, 0));        // aft deckhouse
  g.add(mesh(new THREE.BoxGeometry(18, 2.6, 7), white, -4, 4.8, 0));         // deckhouse
  g.add(mesh(new THREE.BoxGeometry(5, 2.2, 6), white, 7, 7.2, 0));           // bridge
  g.add(mesh(new THREE.CylinderGeometry(1.4, 1.5, 11, 18), buff, -2, 10.5, 0));
  g.add(mesh(new THREE.CylinderGeometry(1.42, 1.42, 1.2, 18), black, -2, 15.4, 0));
  for (const x of [16, -20]) {
    g.add(mesh(new THREE.CylinderGeometry(0.28, 0.36, 22, 8), buff, x, 14, 0));
    g.add(mesh(new THREE.BoxGeometry(0.25, 0.25, 9), buff, x, 19, 0));
  }
  g.add(mesh(new THREE.CylinderGeometry(0.5, 0.6, 5, 10).rotateZ(Math.PI / 2), black, 20, 5.2, 0)); // forward gun
  return g;
}
function warship(spec: Scene3DSpec): Rig {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#c9b496");
  const normals = seaNormals();
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: "#4f5a5c", roughness: 0.32, metalness: 0.15, normalMap: normals, normalScale: new THREE.Vector2(0.2, 0.2) }));
  scene.add(sea);
  const n = clamp(spec.ships ?? 2, 1, 3);
  const ships: THREE.Group[] = [];
  for (let i = 0; i < n; i++) { const s = gunboat(); s.position.set(-i * 95, 0, -i * 70); s.rotation.y = 0.12; scene.add(s); ships.push(s); }
  const sun = new THREE.DirectionalLight("#ffd2a0", 3.2);
  sun.position.set(-400, 90, -600); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -200, right: 200, top: 200, bottom: -200, near: 10, far: 1600 }); sun.shadow.mapSize.set(2048, 2048);
  scene.add(sun, new THREE.HemisphereLight("#e9d9bf", "#2f3536", 1.0));
  const glow = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshBasicMaterial({ color: "#ffe2b8", transparent: true, opacity: 0.55, fog: false }));
  glow.position.set(-1300, 220, -2000); glow.lookAt(0, 0, 0); scene.add(glow);
  return {
    scene, fog: [180, 1400],
    from: [new THREE.Vector3(80, 22, 140), new THREE.Vector3(-35, 4, -30)],
    to: [new THREE.Vector3(20, 18, 118), new THREE.Vector3(-50, 5, -35)],
    tick: (t) => { normals.offset.set(t * 0.004, t * 0.0025); ships.forEach((s, i) => { s.rotation.z = Math.sin(t * 0.7 + i) * 0.006; s.position.y = Math.sin(t * 0.9 + i) * 0.15; }); },
  };
}

// ---------------------------------------------------------------- chamber
// A curved tier: the floor between two radii over an arc, raised to a height (angle 0 points to +z).
function ringSector(r0: number, r1: number, a0: number, a1: number, h: number) {
  const n = 48, pts: THREE.Vector2[] = [];
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; pts.push(new THREE.Vector2(r1 * Math.sin(a), -r1 * Math.cos(a))); }
  for (let i = n; i >= 0; i--) { const a = a0 + ((a1 - a0) * i) / n; pts.push(new THREE.Vector2(r0 * Math.sin(a), -r0 * Math.cos(a))); }
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: h, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);
  return g;
}
function chamber(spec: Scene3DSpec): Rig {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0c0a08");
  const wood = lambert("#4a3020"), carpet = lambert("#3e1f19"), stone = lambert("#8a7c66");
  scene.add(mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), lambert("#2a1e16")));
  scene.add(mesh(new THREE.CircleGeometry(3.2, 40).rotateX(-Math.PI / 2), carpet, 0, 0.01, 0));
  scene.add(mesh(new THREE.BoxGeometry(3.2, 1.2, 1.2), wood, 0, 0.6, -1.5));          // rostrum
  const chair0 = person("stand"); chair0.position.set(0, 0.3, -2.6); scene.add(chair0);
  scene.add(mesh(new THREE.BoxGeometry(4.5, 0.3, 2.2), wood, 0, 0.15, -2.6));
  let k = 0;
  const rnd = () => { const s = Math.sin(++k * 91.7) * 43758.5; return s - Math.floor(s); };
  for (let ring = 0; ring < 6; ring++) {
    const r = 5.5 + ring * 1.7, y = ring * 0.38;
    const steps = Math.round((Math.PI * 0.8 * r) / 1.05);
    scene.add(mesh(ringSector(r - 0.95, r + 0.75, -Math.PI * 0.42, Math.PI * 0.42, y + 0.05), wood));
    for (let i = 0; i <= steps; i++) {
      const a = -Math.PI * 0.4 + (Math.PI * 0.8 * i) / steps;
      const x = r * Math.sin(a), z = r * Math.cos(a);
      const desk = mesh(new THREE.BoxGeometry(0.9, 0.75, 0.35), wood, (r - 0.55) * Math.sin(a), y + 0.4, (r - 0.55) * Math.cos(a));
      desk.rotation.y = a; scene.add(desk);
      if (rnd() < 0.82) { const p = person("sit", rnd() < 0.5 ? SUIT : "#36322c"); p.position.set(x, y, z); p.rotation.y = a + Math.PI; scene.add(p); }
    }
  }
  for (let i = 0; i < 14; i++) { // columns around the back
    const a = -Math.PI * 0.45 + (Math.PI * 0.9 * i) / 13, r = 17.5;
    scene.add(mesh(new THREE.CylinderGeometry(0.45, 0.5, 9, 16), stone, r * Math.sin(a), 4.5, r * Math.cos(a)));
  }
  const top = new THREE.SpotLight("#ffe0b0", 2600, 45, Math.PI / 3.2, 0.5, 1.5);
  top.position.set(0, 20, 7); top.target.position.set(0, 0, 6); top.castShadow = true; top.shadow.mapSize.set(2048, 2048);
  const key = new THREE.DirectionalLight("#ffd9a8", 1.1); key.position.set(-8, 12, -6);
  scene.add(top, top.target, key, new THREE.HemisphereLight("#8a7660", "#120d0a", 1.1));
  return {
    scene, fog: [12, 40],
    from: [new THREE.Vector3(6, 6.5, 15.5), new THREE.Vector3(0, 1.4, 0)],
    to: [new THREE.Vector3(2.5, 5.2, 12.5), new THREE.Vector3(0, 1.2, -0.5)],
  };
}

// ---------------------------------------------------------------- the shot
type Gl = { renderer: THREE.WebGLRenderer; rig: Rig; camera: THREE.PerspectiveCamera };
// Sets that can also be drawn here, live. The others (street, harbour, dig) exist only in Blender: until their clip is
// rendered the shot shows its stamp on a plain dark ground, never another set's picture.
const SETS: Partial<Record<Scene3DSpec["set"], (spec: Scene3DSpec, paper?: THREE.Texture | null) => Rig>> = { study, warship, chamber };

export const Scene3DShot: React.FC<{ spec: Scene3DSpec; t: number; D: number; src: (f: string) => string; top?: number }> = ({ spec, t, D, src, top = 56 }) => {
  // A Blender render, when there is one, replaces the live set; the stamp, figure and grain stay on top.
  const rendered = !!spec.clip;
  const [paper, setPaper] = useState<THREE.Texture | null | undefined>(spec.paper && !rendered ? undefined : null);
  const [handle] = useState(() => delayRender(`scene3d ${spec.set}`));
  useEffect(() => {
    if (!spec.paper || rendered) { continueRender(handle); return; }
    new THREE.TextureLoader().load(src(spec.paper), (tex) => { tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; setPaper(tex); continueRender(handle); },
      undefined, () => { setPaper(null); continueRender(handle); });
  }, []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const gl = useRef<Gl | null>(null);
  useEffect(() => () => { gl.current?.renderer.dispose(); gl.current = null; }, []);

  useEffect(() => {
    const build = SETS[spec.set];
    if (rendered || !build || paper === undefined || !canvas.current) return;
    if (!gl.current) {
      const renderer = new THREE.WebGLRenderer({ canvas: canvas.current, antialias: true, preserveDrawingBuffer: true });
      renderer.setSize(W, H, false);
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
      const rig = build(spec, paper);
      rig.scene.fog = new THREE.Fog(rig.scene.background as THREE.Color, rig.fog[0], rig.fog[1]);
      gl.current = { renderer, rig, camera: new THREE.PerspectiveCamera(spec.set === "warship" ? 28 : 35, W / H, 0.05, 8000) };
    }
    const { renderer, rig, camera } = gl.current;
    // A slow, eased move from the opening framing to the closing one, never still.
    const u = 0.5 - 0.5 * Math.cos(Math.PI * clamp(t / Math.max(D, 1), 0, 1));
    camera.position.lerpVectors(rig.from[0], rig.to[0], u);
    camera.lookAt(new THREE.Vector3().lerpVectors(rig.from[1], rig.to[1], u));
    rig.tick?.(t);
    renderer.render(rig.scene, camera);
  });

  const cine = !TALL && spec.look !== "clean", BAR = Math.round((H - W / 2.39) / 2);
  const comes = (i: number) => { const at = spec.linesAt?.[i]; return at != null ? ease(Math.max(0.8, at - 0.15), Math.max(1.2, at + 0.35), t) : ease(1.4 + i * 0.4, 2 + i * 0.4, t); };
  const small = { fontFamily: SANS, fontSize: fs(13), letterSpacing: TALL ? 1 : 2.5, textTransform: "uppercase" as const, color: "#f3eadacc", textShadow: "0 1px 4px #0008" };
  return (
    <AbsoluteFill style={{ background: "#0b0908", opacity: ease(0, 0.6, t) }}>
      {rendered
        ? <OffthreadVideo src={src(spec.clip!)} muted style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        : <canvas ref={canvas} width={W} height={H} style={{ position: "absolute", inset: 0 }} />}
      <AbsoluteFill style={{ background: "radial-gradient(ellipse 75% 70% at 50% 48%, transparent 45%, #000000b3 100%)" }} />
      <svg width="100%" height="100%" style={{ position: "absolute", opacity: 0.1 }}>
        <filter id="sgrain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#sgrain)" />
      </svg>
      {TALL && <Shade />}
      {/* Cinematic look: 2.39:1 letterbox bars slide in; the stamp sits in the top bar, the captions in the bottom one. */}
      {cine && <>
        <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: BAR * ease(0, 0.7, t), background: "#000" }} />
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: BAR * ease(0, 0.7, t), background: "#000" }} />
      </>}
      <div style={{ position: "absolute", left: TALL ? 60 : 64, top: TALL ? SAFE_TOP : cine && top < 100 ? 20 : top, maxWidth: TALL ? 900 : undefined, opacity: ease(0.4, 1.2, t) }}>
        {(spec.date || spec.place || spec.set === "town") && <div style={{ width: 36, height: 3, background: GOLD, marginBottom: 12 }} />}
        {spec.date && <div style={{ fontFamily: SANS, fontWeight: 700, fontSize: fs(22), letterSpacing: TALL ? 2 : 3.5, color: "#fff7ee", textTransform: "uppercase", textShadow: "0 1px 6px #0009" }}>{spec.date}</div>}
        {spec.place && <div style={{ ...small, marginTop: 6 }}>{spec.place}</div>}
        {spec.set === "town" && <div style={{ ...small, fontSize: TALL ? 22 : 11, color: "#f3eada99", marginTop: 14 }}>Today's street plan · heights simplified</div>}
      </div>
      {/* A town stands on OpenStreetMap's streets, whose licence asks for this, as on a city shot. */}
      {spec.set === "town" && rendered && <div style={{ position: "absolute", ...(TALL ? { left: 60, top: SAFE_TOP - 50 } : { right: 46, top: 34 }), padding: "6px 12px", background: "#071419c0", fontFamily: MONO, fontSize: TALL ? 18 : 13,
        letterSpacing: 1.5, color: "#c9d6d6", textTransform: "uppercase" }}>Buildings: © OpenStreetMap contributors</div>}
      {/* A list over a pale ship or sand: the corner under it goes dark, softly, so white words can be read on a phone. */}
      {!TALL && !spec.figure && !!spec.lines?.length && <div style={{ position: "absolute", left: 0, bottom: cine ? BAR : 0, width: 900, height: 420, opacity: ease(0.8, 1.5, t), background: "radial-gradient(ellipse 100% 100% at 0% 100%, #000000e0 0%, #000000b0 42%, transparent 100%)" }} />}
      {(spec.figure || !!spec.lines?.length) && (
        <div style={{ position: "absolute", left: TALL ? 60 : 64, bottom: TALL ? H - 1270 : cine ? BAR + 34 : 170, opacity: ease(0.8, 1.5, t), transform: `translateY(${16 * (1 - ease(0.8, 1.5, t))}px)` }}>
          {spec.figure && <div style={{ fontFamily: SANS, fontWeight: 800, fontSize: TALL ? 118 : 66, ...(TALL ? { lineHeight: 1 } : {}), color: "#fff7ee", letterSpacing: 1, textShadow: "0 4px 24px #000c" }}>{spec.figure}</div>}
          {(spec.lines ?? []).map((l, i) => (
            // Under a figure the lines are the shot's point, so they are set large enough to read on a phone (an editor's note,
            // Dec 2026: small mono caps were unreadable), each coming in as its words are said when the plan has timed them.
            <div key={i} style={{ fontFamily: SANS, fontWeight: 600, fontSize: spec.figure ? fs(38) : fs(30), color: "#efe6d6", marginTop: i ? 8 : 14, textShadow: "0 1px 3px #000, 0 0 12px #000, 0 0 28px #000",
              opacity: comes(i), transform: `translateY(${10 * (1 - comes(i))}px)` }}>{l}</div>
          ))}
        </div>
      )}
    </AbsoluteFill>
  );
};
