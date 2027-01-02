import { useEffect, useRef, useState } from "react";
import { AbsoluteFill, continueRender, delayRender } from "remotion";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GOLD, MONO, SANS, clamp, ease } from "../theme";
import { H, SAFE_TOP, TALL, W, fs } from "../size";
import type { CitySpec } from "../types";

// An illustrative aerial of a real street plan, in the "architect's model" style: OpenStreetMap footprints
// (tools/maps/city.mjs) extruded as plain sand-coloured blocks with faint window rows, a few tiled roofs,
// clumps of trees in the parks, low warm sun with shadows, and heavy haze. The camera drifts and pushes in
// on the focus point (the city file's origin), which can carry a red glow and a label.

const FLOOR = 3.4;

type CityData = {
  credit: string; land: number[][]; islands: number[][][];
  buildings: { h: number | null; l: number | null; o: number[][]; i?: number[][][] }[];
  greens: { name: string | null; ring: number[][] }[]; roads: { w: number; pts: number[][] }[];
};

const HAZE = "#c8b799";
// A stable pseudo-random number per index, so every frame builds the same city.
const rnd = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const shape = (o: number[][], holes: number[][][] = []) => {
  const s = new THREE.Shape(o.map(([x, y]) => new THREE.Vector2(x, y)));
  s.holes = holes.map((h) => new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  return s;
};
const inside = (r: number[][], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

// Walls get rows of dark windows (faded out where they would shimmer); roofs are sand or, for some
// buildings, muted terracotta tile.
const BLOCK = `
vec3 hex(float r, float g, float b) { return pow(vec3(r, g, b) / 255.0, vec3(2.2)); }
vec3 block(vec3 p, vec3 n, float tone, float top) {
  vec3 sand = mix(hex(222.,205.,173.), hex(198.,178.,144.), tone);
  if (n.y > 0.5) return tone > 0.7 ? mix(hex(166.,124.,100.), hex(150.,112.,92.), tone) : sand * 0.95;
  vec2 tng = normalize(vec2(-n.z, n.x));
  float u = dot(p.xz, tng) / 3.1, v = p.y / ${FLOOR.toFixed(1)};
  float fu = fract(u), fv = fract(v);
  float win = step(0.3, fu) * step(fu, 0.7) * step(0.32, fv) * step(fv, 0.74);
  win *= step(1.4, p.y) * step(p.y, top - 1.0);
  float fade = 1.0 - smoothstep(0.18, 0.45, max(fwidth(u), fwidth(v)));
  return mix(sand, sand * 0.42, win * fade * 0.9);
}`;

type Scene = { root: THREE.Group; focus: THREE.Vector3; size: number };
const scenes: Record<string, Promise<Scene>> = {};

function build(c: CityData, spec: CitySpec): Scene {
  const root = new THREE.Group();
  const flat = (g: THREE.BufferGeometry, y: number) => { g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g; };
  const lambert = (color: string) => new THREE.MeshLambertMaterial({ color });
  // Sea, ground, streets and lawns lie within a metre of each other, too close to be told apart by depth from far away: now one won, now
  // another, and the city flashed. They are painted in this order instead, and everything that stands comes on top.
  const laid = (mesh: THREE.Mesh, n: number) => { const m = mesh.material as THREE.Material; m.depthTest = m.depthWrite = false; mesh.renderOrder = n - 10; };

  // Sea, then land on top of it.
  const sea = new THREE.Mesh(flat(new THREE.PlaneGeometry(120000, 120000), -0.6), lambert("#5f6d6e"));
  sea.receiveShadow = true;
  const ground = new THREE.Mesh(flat(new THREE.ShapeGeometry([shape(c.land), ...c.islands.map((r) => shape(r))]), 0), lambert("#bba886"));
  ground.receiveShadow = true;
  laid(sea, 0); laid(ground, 1);
  root.add(sea, ground);

  // Streets as flat ribbons.
  const quads: number[] = [];
  for (const r of c.roads) for (let k = 1; k < r.pts.length; k++) {
    const [x0, y0] = r.pts[k - 1], [x1, y1] = r.pts[k], L = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = (-(y1 - y0) / L) * r.w / 2, ny = ((x1 - x0) / L) * r.w / 2;
    const a = [x0 + nx, 0.05, -(y0 + ny)], b = [x0 - nx, 0.05, -(y0 - ny)], d = [x1 + nx, 0.05, -(y1 + ny)], e = [x1 - nx, 0.05, -(y1 - ny)];
    quads.push(...a, ...b, ...d, ...d, ...b, ...e);
  }
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute("position", new THREE.Float32BufferAttribute(quads, 3));
  roadGeo.computeVertexNormals();
  const roadMat = lambert("#8f8068"); roadMat.side = THREE.DoubleSide;
  const roads = new THREE.Mesh(roadGeo, roadMat);
  roads.receiveShadow = true;
  laid(roads, 2);
  root.add(roads);

  // Parks: a muted green floor and clumps of low-poly trees.
  if (c.greens.length) {
    const lawn = new THREE.Mesh(flat(new THREE.ShapeGeometry(c.greens.map((g) => shape(g.ring))), 0.1), lambert("#8d9363"));
    lawn.receiveShadow = true;
    laid(lawn, 3);
    root.add(lawn);
    const spots: number[][] = [];
    c.greens.forEach((g, gi) => {
      const xs = g.ring.map((p) => p[0]), ys = g.ring.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const n = Math.min(400, Math.round(((x1 - x0) * (y1 - y0)) / 90));
      for (let k = 0; k < n * 3 && spots.length < 20000; k++) {
        const x = x0 + rnd(gi * 977 + k * 2) * (x1 - x0), y = y0 + rnd(gi * 977 + k * 2 + 1) * (y1 - y0);
        if (inside(g.ring, x, y) && rnd(gi * 31 + k) < 0.45) spots.push([x, y, 2.6 + rnd(k * 7 + gi) * 2.6]);
      }
    });
    const tree = new THREE.IcosahedronGeometry(1, 0);
    const trees = new THREE.InstancedMesh(tree, lambert("#5f6b3f"), spots.length);
    const m = new THREE.Matrix4();
    spots.forEach(([x, y, s], k) => { m.makeScale(s, s * 0.9, s); m.setPosition(x, s * 0.9 + 0.4, -y); trees.setMatrixAt(k, m); });
    trees.castShadow = trees.receiveShadow = true;
    root.add(trees);
  }

  // Buildings: one merged mesh, with a per-building tone and roof height as attributes for the shader.
  // Period scenes cap the storeys, which takes out most modern towers.
  const maxH = (spec.year && spec.year < 1950 ? 5 : 60) * FLOOR + 1;
  const parts: THREE.BufferGeometry[] = [];
  c.buildings.forEach((b, k) => {
    const h = clamp(b.h ?? ((b.l ?? 2) * FLOOR + 1), 3.5, maxH) * (0.97 + rnd(k) * 0.06);
    const g = new THREE.ExtrudeGeometry(shape(b.o, b.i), { depth: h, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    const n = g.attributes.position.count;
    g.setAttribute("tone", new THREE.Float32BufferAttribute(new Array(n).fill(rnd(k + 9000)), 1));
    g.setAttribute("top", new THREE.Float32BufferAttribute(new Array(n).fill(h), 1));
    parts.push(g.index ? g.toNonIndexed() : g);
  });
  const blocks = mergeGeometries(parts, false)!;
  parts.forEach((g) => g.dispose());
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float tone;\nattribute float top;\nvarying float vTone;\nvarying float vTop;\nvarying vec3 vWP;\nvarying vec3 vWN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTone = tone; vTop = top;\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * normal);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vTone;\nvarying float vTop;\nvarying vec3 vWP;\nvarying vec3 vWN;\n" + BLOCK)
      .replace("#include <color_fragment>", "diffuseColor.rgb = block(vWP, normalize(vWN), vTone, vTop);");
  };
  const mesh = new THREE.Mesh(blocks, mat);
  mesh.castShadow = mesh.receiveShadow = true;
  root.add(mesh);

  return { root, focus: new THREE.Vector3(0, 0, 0), size: 3000 };
}

type Gl = { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; fog: THREE.Fog; glow: THREE.Group };
function makeGl(canvas: HTMLCanvasElement, s: Scene): Gl {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(HAZE);
  const fog = new THREE.Fog(HAZE, 800, 3000);
  scene.fog = fog;
  scene.add(s.root);

  // Low warm afternoon sun from the south-west; its shadow box follows the focus.
  const sun = new THREE.DirectionalLight("#ffe0b0", 3.1);
  sun.position.copy(s.focus).add(new THREE.Vector3(-700, 620, 520));
  sun.target.position.copy(s.focus);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -1300, right: 1300, top: 1300, bottom: -1300, near: 10, far: 3000 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target, new THREE.HemisphereLight("#efe3cc", "#5d4c38", 0.75));

  // The focus glow: a soft red pool and a hot core, both additive.
  const tex = (() => {
    const cv = document.createElement("canvas"); cv.width = cv.height = 128;
    const g = cv.getContext("2d")!, r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "#ffffff"); r.addColorStop(0.25, "#ffffffaa"); r.addColorStop(1, "#ffffff00");
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(cv);
  })();
  const disc = (radius: number, color: string, y: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    m.rotateX(-Math.PI / 2); m.position.y = y; return m;
  };
  const glow = new THREE.Group();
  glow.add(disc(90, "#ff2a12", 0.6), disc(28, "#ffb0a0", 0.8));
  glow.position.copy(s.focus);
  scene.add(glow);
  return { renderer, scene, camera: new THREE.PerspectiveCamera(30, W / H, 5, 40000), fog, glow };
}

export const CityShot: React.FC<{ spec: CitySpec; t: number; D: number; src: (f: string) => string; top?: number }> = ({ spec, t, D, src, top = 56 }) => {
  const [city, setCity] = useState<{ data: CityData; scene: Scene } | null>(null);
  const [handle] = useState(() => delayRender(`city ${spec.file}`));
  useEffect(() => {
    const url = src(spec.file);
    const key = url + String(spec.year ?? "");
    let data: CityData;
    (scenes[key] ??= fetch(url).then((r) => r.json()).then((d: CityData) => { data = d; return build(d, spec); }))
      .then(async (scene) => { data ??= await (await fetch(url)).json(); setCity({ data, scene }); continueRender(handle); });
  }, []);

  const canvas = useRef<HTMLCanvasElement>(null);
  const gl = useRef<Gl | null>(null);
  useEffect(() => () => { gl.current?.renderer.dispose(); gl.current = null; }, []);

  // Camera: a slow drift around and in towards the focus, dropping a little lower as it comes.
  const u = clamp(t / D, 0, 1), su = 0.5 - 0.5 * Math.cos(Math.PI * u);
  const k = (spec.radius ?? 1200) / 1200, d0 = 1500 * k, d1 = 1000 * k;
  const dist = d0 + (d1 - d0) * su;
  const elev = ((40 - 7 * su) * Math.PI) / 180, az = ((-22 + 16 * su) * Math.PI) / 180;
  const place = (cam: THREE.PerspectiveCamera, f: THREE.Vector3) => {
    cam.position.set(f.x + dist * Math.cos(elev) * Math.sin(az), dist * Math.sin(elev), f.z + dist * Math.cos(elev) * Math.cos(az));
    cam.lookAt(f);
    cam.near = dist * 0.1; cam.far = dist * 30;   // no nearer than needed: depth is told apart best close to the near end
    cam.setViewOffset(W, H, 0, H * (TALL ? 0.06 : -0.04), W, H);
    cam.updateMatrixWorld();
  };

  useEffect(() => {
    if (!city || !canvas.current) return;
    gl.current ??= makeGl(canvas.current, city.scene);
    const { renderer, scene, camera, fog, glow } = gl.current;
    place(camera, city.scene.focus);
    fog.near = dist * 0.3; fog.far = dist * 2.1;
    const on = spec.glow ? ease(0.8, 2.2, t) : 0;
    glow.visible = on > 0;
    glow.children.forEach((m, k) => {
      (((m as THREE.Mesh).material) as THREE.MeshBasicMaterial).opacity = on * (k ? 0.95 : 0.75 + 0.2 * Math.sin(t * 2.4));
    });
    renderer.render(scene, camera);
  });

  if (!city) return <AbsoluteFill style={{ background: HAZE }} />;
  const cam = gl.current?.camera ?? new THREE.PerspectiveCamera(30, W / H, 5, 40000);
  place(cam, city.scene.focus);
  const fp = city.scene.focus.clone().add(new THREE.Vector3(0, 10, 0)).project(cam);
  const fx = ((fp.x + 1) / 2) * W, fy = ((1 - fp.y) / 2) * H;
  const small = { fontFamily: SANS, fontSize: fs(13), letterSpacing: TALL ? 1 : 2.5, textTransform: "uppercase" as const, color: "#f3eadacc", textShadow: "0 1px 4px #0006" };

  return (
    <AbsoluteFill style={{ background: HAZE, opacity: ease(0, 0.6, t) }}>
      <canvas ref={canvas} width={W} height={H} style={{ position: "absolute", inset: 0 }} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 50%, transparent 50%, #2a1f1499 100%)" }} />
      <svg width="100%" height="100%" style={{ position: "absolute", opacity: 0.09 }}>
        <filter id="cgrain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#cgrain)" />
      </svg>
      {spec.label && (
        <div style={{ position: "absolute", left: fx, top: fy, transform: "translate(-50%, -100%)", textAlign: "center", opacity: ease(1.6, 2.4, t) }}>
          <div style={{ ...small, fontSize: fs(17), fontWeight: 700, color: "#fff7ee", letterSpacing: TALL ? 2 : 4, whiteSpace: "nowrap" }}>{spec.label}</div>
          <div style={{ width: 2, height: 46, margin: "10px auto 0", background: "linear-gradient(#fff7ee, #fff7ee55)" }} />
        </div>
      )}
      {/* Stamp and notes sit at the top: the bottom of the frame belongs to the captions. */}
      <div style={{ position: "absolute", left: TALL ? 60 : 64, top: TALL ? SAFE_TOP : top, maxWidth: TALL ? 900 : undefined, opacity: ease(0.4, 1.2, t) }}>
        <div style={{ width: 36, height: 3, background: GOLD, marginBottom: 12 }} />
        {spec.date && <div style={{ fontFamily: SANS, fontWeight: 700, fontSize: fs(22), letterSpacing: TALL ? 2 : 3.5, color: "#fff7ee", textTransform: "uppercase", textShadow: "0 1px 6px #0007" }}>{spec.date}</div>}
        {spec.place && <div style={{ ...small, marginTop: 6 }}>{spec.place}</div>}
        <div style={{ ...small, fontSize: TALL ? 22 : 11, color: "#f3eada99", marginTop: 14 }}>
          {spec.caption ?? "Illustrative · today's street plan · heights simplified"}
        </div>
      </div>
      <div style={{ position: "absolute", ...(TALL ? { left: 60, top: SAFE_TOP - 50 } : { right: 46, top: 34 }), padding: "6px 12px", background: "#071419c0", fontFamily: MONO, fontSize: TALL ? 18 : 13,
        letterSpacing: 1.5, color: "#c9d6d6", textTransform: "uppercase" }}>{city.data.credit}</div>
    </AbsoluteFill>
  );
};
