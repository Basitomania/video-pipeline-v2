import { useEffect, useRef, useState } from "react";
import { AbsoluteFill, continueRender, delayRender } from "remotion";
import * as THREE from "three";
import type { ShotProps } from "./Cards";
import type { MapSpec } from "../types";
import { GOLD, MAP, MONO, SANS, clamp, comes, ease } from "../theme";
import { H, SAFE_TOP, TALL, W, fs } from "../size";
import { caspian } from "../caspian";
import { FILL, FillLabel, MapStamp, STYLE, Tag, dot, edgeAlpha, fillAlpha, fitSpan, own, partNames, placeSides, solid, tone } from "./Map";
import { clipLine, clipRing, type P3 } from "../near";

// A map shot as 3D relief: elevation tiles (plan.mjs copies them in) become a lit mesh, tinted in the
// map palette, and the camera tilts down and pushes in over the shot. Places, arrows, sourced lines,
// labels and the on-screen text follow the flat map's rules, placed by projecting onto the terrain.

const COAST = 3; // metres treated as sea level: the source has a mesh of 0-1 m values in shallow water
const MAX_VERTS = 1.6e6;
const BG = "#080909", HAZE = "#a9cfdc";   // what is behind the land: night, or the haze of a daylight map

type World = { lakes: number[][][]; lake_years?: number[]; borders: number[][][]; fills?: number[][][][] };
type Mesh = { elev: Float32Array; w: number; h: number; geo: THREE.BufferGeometry; upm: number };

// Corvid's palette: dark grey land with a faint paper mottle, lighter as it rises, and a near-black sea.
const TINT = `
vec3 hex(float r, float g, float b) { return pow(vec3(r, g, b) / 255.0, vec3(2.2)); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y);
}
uniform float bright;
vec3 tint(float e, vec2 p) {
  vec3 land = mix(hex(86.,85.,80.), hex(104.,102.,96.), smoothstep(0.0, 300.0, e));
  land = mix(land, hex(126.,123.,116.), smoothstep(300.0, 1500.0, e));
  land = mix(land, hex(150.,147.,140.), smoothstep(1500.0, 3500.0, e));
  vec3 day = mix(hex(196.,176.,126.), hex(214.,193.,142.), smoothstep(0.0, 300.0, e));
  day = mix(day, hex(186.,150.,104.), smoothstep(300.0, 1500.0, e));
  land = mix(land, mix(day, hex(238.,228.,208.), smoothstep(1500.0, 3500.0, e)), bright);
  float m = noise2(p * 0.012) * 0.6 + noise2(p * 0.05) * 0.4;
  land *= 0.86 + 0.24 * m;
  vec3 sea = mix(hex(22.,24.,26.), hex(11.,12.,13.), smoothstep(0.0, -400.0, e));
  sea = mix(sea, mix(hex(58.,146.,176.), hex(24.,88.,120.), smoothstep(0.0, -400.0, e)), bright);
  vec3 c = mix(sea, land, smoothstep(-2.0, 2.0, e));
  float w = fwidth(e) * 1.2;
  return mix(c, mix(hex(58.,57.,54.), hex(255.,246.,220.), bright), (1.0 - smoothstep(0.0, w, abs(e))) * 0.6);
}`;

const meshes: Record<string, Promise<Mesh>> = {};
const worlds: Record<string, Promise<World>> = {};
const tileLat = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;

function loadMesh(m: MapSpec, src: (f: string) => string): Promise<Mesh> {
  const T = m.terrain!;
  const key = `${T.z}/${T.x0}/${T.y0}/${T.nx}/${T.ny}`;
  return (meshes[key] ??= (async () => {
    const w = T.nx * 256, h = T.ny * 256;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    await Promise.all(T.tiles.map(async (q) => {
      const img = new Image(); img.src = src(q.file); await img.decode();
      ctx.drawImage(img, q.col * 256, q.row * 256);
    }));
    const px = ctx.getImageData(0, 0, w, h).data;
    const raw = new Float32Array(w * h);
    for (let i = 0; i < raw.length; i++) raw[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
    const lats = Array.from({ length: h }, (_, y) => tileLat(T.y0 + (y + 0.5) / 256, T.z)), lon0 = (T.x0 / 2 ** T.z) * 360 - 180, lonPx = 360 / (256 * 2 ** T.z);
    for (let i = 0; i < raw.length; i++) raw[i] = caspian(raw[i], lon0 + ((i % w) + 0.5) * lonPx, lats[Math.floor(i / w)]);
    // A light 3x3 blur takes out tile noise; then sea level moves up by COAST.
    const elev = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let n = 0, s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const k = dx || dy ? 1 : 4; s += raw[yy * w + xx] * k; n += k;
      }
      elev[y * w + x] = s / n - COAST;
    }
    // World units are source pixels; metres per pixel from the latitude at the mosaic's middle.
    const latMid = tileLat(T.y0 + T.ny / 2, T.z);
    const upm = (256 * 2 ** T.z) / (40075016.7 * Math.cos((latMid * Math.PI) / 180));
    const exag = clamp(7 * Math.sqrt(2 ** (8 - T.z)), 4, 22);
    const step = Math.max(1, Math.ceil(Math.sqrt((w * h) / MAX_VERTS)));
    const nx = Math.floor((w - 1) / step) + 1, ny = Math.floor((h - 1) / step) + 1;
    const pos = new Float32Array(nx * ny * 3), ev = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const e = elev[j * step * w + i * step], k = j * nx + i;
      // The sea floor is flattened (and kept just below the coast) so the land reads as the subject.
      pos[k * 3] = i * step - w / 2;
      pos[k * 3 + 1] = e > 0 ? e * upm * exag : Math.max(-1.5, e * upm * 0.4) - 0.15;
      pos[k * 3 + 2] = j * step - h / 2;
      ev[k] = e;
    }
    const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
    let n = 0;
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, d = a + nx, e = d + 1;
      idx[n++] = a; idx[n++] = d; idx[n++] = b; idx[n++] = b; idx[n++] = d; idx[n++] = e;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("elev", new THREE.BufferAttribute(ev, 1));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    return { elev, w, h, geo, upm: upm * exag };
  })());
}

type Gl = { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; fog: THREE.Fog };
function makeGl(canvas: HTMLCanvasElement, mesh: Mesh, bright: boolean): Gl {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(bright ? HAZE : BG);
  const fog = new THREE.Fog(bright ? HAZE : BG, 500, 1150);
  scene.fog = fog;
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.bright = { value: bright ? 1 : 0 };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float elev;\nvarying float vElev;\nvarying vec2 vGround;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvElev = elev;\nvGround = position.xz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vElev;\nvarying vec2 vGround;\n" + TINT)
      .replace("#include <color_fragment>", "diffuseColor.rgb = tint(vElev, vGround);");
  };
  scene.add(new THREE.Mesh(mesh.geo, mat));
  const sun = new THREE.DirectionalLight("#f4f0e8", 2.7);
  sun.position.set(-1, 0.9, -0.8); // north-west light, the cartographic convention
  scene.add(sun, new THREE.HemisphereLight("#d9d8d3", bright ? "#8f8468" : "#1b1a18", bright ? 1.5 : 0.85));
  return { renderer, scene, camera: new THREE.PerspectiveCamera(30, W / H, 1, 20000), fog };
}

export const TerrainShot: React.FC<ShotProps> = ({ clip, t, D, src }) => {
  const m = clip.map!, T = m.terrain!, hue = m.bright ? MAP.bright : MAP.dark, back = m.bright ? HAZE : BG;
  const period = !!m.year && m.year < 1995;
  const [mesh, setMesh] = useState<Mesh | null>(null);
  const [world, setWorld] = useState<World | null>(null);
  const [handle] = useState(() => delayRender(`terrain ${clip.id}`));
  useEffect(() => {
    const w = src(m.world);
    Promise.all([loadMesh(m, src), (worlds[w] ??= fetch(w).then((r) => r.json()))])
      .then(([me, wo]) => { setMesh(me); setWorld(wo); continueRender(handle); });
  }, []);

  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const gl = useRef<Gl | null>(null);
  useEffect(() => () => { gl.current?.renderer.dispose(); gl.current = null; }, []);

  // Lon/lat to world units, with the ground height there (lift adds above it).
  const N = 256 * 2 ** T.z;
  const toPx = (lon: number, lat: number) => {
    let x = ((lon + 180) / 360) * N - T.x0 * 256;
    if (x < -N / 2) x += N;
    if (x > N / 2 + T.nx * 256) x -= N;
    const r = (clamp(lat, -85, 85) * Math.PI) / 180;
    return [x, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N - T.y0 * 256];
  };
  const ground = (x: number, y: number) => {
    if (!mesh) return 0;
    const e = mesh.elev[clamp(Math.round(y), 0, mesh.h - 1) * mesh.w + clamp(Math.round(x), 0, mesh.w - 1)];
    return Math.max(0, e) * mesh.upm;
  };
  const at = (lon: number, lat: number, lift = 0) => {
    const [x, y] = toPx(lon, lat);
    return new THREE.Vector3(x - (mesh?.w ?? 0) / 2, ground(x, y) + lift, y - (mesh?.h ?? 0) / 2);
  };

  // Camera: the flat map's framing (fitted span, 1.35x push-in), seen from 60 degrees tilting to 42,
  // with a slight orbit. Visible width at the target is 0.953 x distance for a 30-degree lens at 16:9.
  const span = fitSpan(m, 1920, 1080); // the elevation tiles are cut for this
  const u = ease(0, D, t);
  const spanUnits = (span / 360) * N * (1.35 - 0.35 * u);
  const dist = spanUnits / 0.953;
  const tilt = ((60 - 18 * u) * Math.PI) / 180, az = ((-6 + 14 * u) * Math.PI) / 180;
  const target = mesh ? at(m.center[0], m.center[1]) : new THREE.Vector3();
  const place = (cam: THREE.PerspectiveCamera) => {
    cam.position.set(target.x + dist * Math.cos(tilt) * Math.sin(az), target.y + dist * Math.sin(tilt), target.z + dist * Math.cos(tilt) * Math.cos(az));
    cam.lookAt(target);
    // The target sits a little above the middle of the frame, as on the flat map.
    cam.setViewOffset(W, H, 0, H * (TALL ? 0.09 : 0.03), W, H);
    cam.updateMatrixWorld();
  };
  const proj = (v: THREE.Vector3, cam: THREE.PerspectiveCamera) => { const p = v.clone().project(cam); return [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H, p.z]; };

  useEffect(() => {
    if (!mesh || !world || !canvas.current || !overlay.current) return;
    gl.current ??= makeGl(canvas.current, mesh, !!m.bright);
    const { renderer, scene, camera: cam, fog } = gl.current;
    place(cam);
    fog.near = dist * 1.2; fog.far = dist * 2.8;
    renderer.render(scene, cam);

    const ctx = overlay.current.getContext("2d")!;
    ctx.clearRect(0, 0, W, H);
    const P = (lon: number, lat: number, lift = 0) => proj(at(lon, lat, lift), cam);
    // A path along the ground, subdivided so it follows the relief, as the camera sees it; then cut off in front of the
    // camera (near.ts) and projected: a closed outline as one shape, a line as the pieces of it that are in front.
    const eye = (lon: number, lat: number, lift: number): P3 => { const v = at(lon, lat, lift).applyMatrix4(cam.matrixWorldInverse); return [v.x, v.y, v.z]; };
    const onto = ([x, y, z]: P3) => { const p = new THREE.Vector3(x, y, z).applyMatrix4(cam.projectionMatrix); return [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H]; };
    const near = dist * 0.1; // well outside the picture: the nearest ground in it is several times further away
    const ring = (pts: number[][], lift: number) => clipRing(drape(pts, lift), near).map(onto);
    const runs = (pts: number[][], lift: number) => clipLine(drape(pts, lift), near).map((r) => r.map(onto));
    const drape = (pts: number[][], lift: number) => {
      const out: P3[] = [];
      pts.forEach(([lon, lat], k) => {
        if (k) {
          const [lo0, la0] = pts[k - 1], [x0, y0] = toPx(lo0, la0), [x1, y1] = toPx(lon, lat);
          const n = Math.min(40, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3));
          for (let s = 1; s < n; s++) out.push(eye(lo0 + ((lon - lo0) * s) / n, la0 + ((lat - la0) * s) / n, lift));
        }
        out.push(eye(lon, lat, lift));
      });
      return out;
    };
    const stroke = (pts: number[][]) => { ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };

    // Lakes the DEM shows as land (reservoirs such as Gatun): filled if they existed in the map's year.
    ctx.beginPath();
    world.lakes.forEach((r, i) => {
      if (period && (world.lake_years?.[i] ?? 0) > m.year!) return;
      clipRing(r.map(([lon, lat]) => eye(lon, lat, 0.3)), near).map(onto).forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
    });
    ctx.fillStyle = m.bright ? hue.lake : "#121314"; ctx.fill("evenodd"); ctx.strokeStyle = m.bright ? hue.shore : "#3a3936"; ctx.lineWidth = 1; ctx.stroke();
    if (!period) {
      ctx.setLineDash([7, 6]); ctx.strokeStyle = hue.border; ctx.lineWidth = 1.6;
      for (const b of world.borders) for (const r of runs(b, 0.5)) { stroke(r); ctx.stroke(); }
      ctx.setLineDash([]);
    }
    // Country fills: the shape washes in over the relief (which still shows through), with a bright edge.
    (m.fills ?? []).forEach((f, i) => {
      const a = fillAlpha(f, t), e = edgeAlpha(f, t), rings = world.fills?.[i];
      if (e <= 0 || !rings) return;
      ctx.beginPath();
      for (const r of rings) { ring(r, 0.6).forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }
      const c = FILL[f.color] ?? FILL.red;
      ctx.globalAlpha = a; ctx.fillStyle = f.inside ? solid(f.color) : c.fill; ctx.fill("evenodd");
      ctx.lineJoin = "round"; ctx.globalAlpha = e; ctx.strokeStyle = c.edge; ctx.lineWidth = 2.4; ctx.stroke(); ctx.globalAlpha = 1;
    });
    // Sourced lines draw on in turn, draped on the ground.
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    (m.lines ?? []).forEach((ln, i) => {
      const st = STYLE[ln.style] ?? STYLE.border, p = ease(0.6 + i * 0.9, 1.9 + i * 0.9, t);
      if (p <= 0) return;
      const pts = runs(ln.points.map((q) => [q.lon, q.lat]), 1)[0]; if (!pts) return;
      const segs = pts.slice(1).map((q, k) => Math.hypot(q[0] - pts[k][0], q[1] - pts[k][1]));
      let left = segs.reduce((n, d) => n + d, 0) * p;
      const part = [pts[0]];
      for (let k = 0; k < segs.length && left > 0; k++) {
        const f = Math.min(1, left / segs[k]);
        part.push([pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f]); left -= segs[k];
      }
      stroke(part); ctx.strokeStyle = "#000000aa"; ctx.lineWidth = st.width + 5; ctx.stroke();
      ctx.setLineDash(st.dash); ctx.strokeStyle = own(ln, st.color); ctx.lineWidth = st.width; ctx.stroke(); ctx.setLineDash([]);
    });
    // Arrows: an arc lifted off the ground, drawn out over a second, with a head.
    const byName = Object.fromEntries((m.places ?? []).map((p) => [p.name, p]));
    (m.arrows ?? []).forEach((ar, i) => {
      const A = byName[ar.from], B = byName[ar.to], p = comes(ar.at ?? 0.8 + i * 0.6, 1.1, t);
      if (!A || !B || p <= 0) return;
      const [ax, ay] = toPx(A.lon, A.lat), [bx, by] = toPx(B.lon, B.lat);
      const base = Math.max(ground(ax, ay), ground(bx, by)), rise = Math.hypot(bx - ax, by - ay) * 0.22;
      const pts: number[][] = [];
      for (let k = 0; k <= 60 * p; k++) {
        const f = k / 60, v = at(A.lon + (B.lon - A.lon) * f, A.lat + (B.lat - A.lat) * f);
        v.y = base + 2 + rise * Math.sin(Math.PI * f);
        pts.push(proj(v, cam));
      }
      stroke(pts); ctx.strokeStyle = "#000000cc"; ctx.lineWidth = 10; ctx.stroke(); ctx.strokeStyle = own(ar, GOLD); ctx.lineWidth = 5; ctx.stroke();
      if (p > 0.97 && pts.length > 3) {
        const [hx, hy] = pts[pts.length - 1], [qx, qy] = pts[pts.length - 4], ang = Math.atan2(hy - qy, hx - qx);
        ctx.fillStyle = own(ar, GOLD); ctx.beginPath(); ctx.moveTo(hx, hy);
        ctx.lineTo(hx - 24 * Math.cos(ang - 0.45), hy - 24 * Math.sin(ang - 0.45)); ctx.lineTo(hx - 24 * Math.cos(ang + 0.45), hy - 24 * Math.sin(ang + 0.45)); ctx.fill();
      }
    });
    (m.places ?? []).forEach((pl, i) => {
      const a = comes(pl.at ?? 0.3 + i * 0.25, 0.4, t);
      if (a <= 0) return;
      const [x, y, z] = P(pl.lon, pl.lat, 0.5); if (z >= 1) return;
      ctx.globalAlpha = a;
      ctx.fillStyle = "#f1ece2"; ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = dot(pl); ctx.beginPath(); ctx.arc(x, y, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    });
  });

  if (!mesh || !world) return <AbsoluteFill style={{ background: back }} />;
  // Labels are placed with this frame's camera (the same placement the effect above renders with).
  const cam = gl.current?.camera ?? new THREE.PerspectiveCamera(30, W / H, 1, 20000);
  place(cam);
  const labels = layout(m, t, (lon, lat, lift = 0) => proj(at(lon, lat, lift), cam));
  const ty = clip.chapter ? 250 : 90;

  return (
    <AbsoluteFill style={{ background: back, opacity: ease(0, 0.5, t) }}>
      <canvas ref={canvas} width={W} height={H} style={{ position: "absolute", inset: 0 }} />
      <canvas ref={overlay} width={W} height={H} style={{ position: "absolute", inset: 0 }} />
      <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 45%, transparent 45%, ${m.bright ? hue.edge : "#000000e0"} 100%)` }} />
      <svg width="100%" height="100%" style={{ position: "absolute", opacity: 0.08 }}>
        <filter id="tgrain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#tgrain)" />
      </svg>
      {(m.fills ?? []).map((f, i) => {
        const a = fillAlpha(f, t);
        if (!f.label || a <= 0) return null;
        const [x, y, z] = proj(at(f.labelAt[0], f.labelAt[1], 2), cam);
        return z < 1 ? <FillLabel key={`f${i}`} text={f.label} x={x} y={y} a={a} color={f.color} /> : null;
      })}
      {labels.regions.map((r, i) => (
        <div key={`r${i}`} style={{ position: "absolute", left: r.x, top: r.y, transform: "translate(-50%, -50%)", whiteSpace: "nowrap", opacity: r.a * (r.water ? 0.7 : 0.82),
          fontFamily: SANS, fontWeight: r.water ? 500 : 600, fontSize: fs(r.water ? 17 : 22), letterSpacing: r.water ? 5 : 9, textTransform: "uppercase",
          color: r.water ? hue.water : tone(r) ?? "#ece6da", textShadow: m.bright ? hue.shadow : "0 1px 8px #000000cc" }}>{r.name}</div>
      ))}
      {labels.places.map((p, i) => (
        <div key={`p${i}`} style={{ position: "absolute", top: p.y - fs(22) * 0.68, ...(p.left ? { right: W - p.x + 20 } : { left: p.x + 20 }), opacity: p.a, whiteSpace: "nowrap",
          fontFamily: SANS, fontWeight: TALL ? 700 : 600, fontSize: fs(22), letterSpacing: TALL ? 1 : 3, textTransform: "uppercase", color: "#f4efe6", textShadow: hue.shadow }}>{p.name}</div>
      ))}
      {labels.lines.map((l, i) => <Tag key={`l${i}`} text={l.text} x={l.x} y={l.y} bar={l.color} opacity={l.a} />)}
      <MapStamp label={m.label} text={clip.text.slice(0, 2)} top={ty} t={t} bright={m.bright} />
      <div style={{ position: "absolute", ...(TALL ? { left: 60, top: SAFE_TOP - 50 } : { right: 46, top: clip.credit ? 80 : 34 }), padding: "6px 12px", background: "#0b0b0ac0", fontFamily: MONO, fontSize: TALL ? 17 : 13,
        letterSpacing: TALL ? 0 : 1.5, color: "#c9d6d6", textTransform: "uppercase" }}>{T.credit}</div>
    </AbsoluteFill>
  );
};

// Region names fade out near the frame edges (and above the captions); a region label that would sit on a
// town name moves down a line. Line tags sit beside the middle of their line, on the side with more room.
function layout(m: MapSpec, t: number, P: (lon: number, lat: number, lift?: number) => number[]) {
  const sides = placeSides(m, 0.6), places = (m.places ?? []).map((p, i) => {
    const [x, y, z] = P(p.lon, p.lat, 0.5);
    return { name: p.name, x, y: y + sides[i].dy, left: sides[i].left ?? x > W * (TALL ? 0.55 : 0.72), a: z < 1 ? comes(p.at ?? 0.3 + i * 0.25, 0.4, t) : 0 };
  });
  if (TALL) partNames(m, W / (fitSpan(m, 1920, 1080) * 1.35), places);
  const boxes = places.map((p) => ({ x0: p.left ? p.x - 30 - p.name.length * 17 : p.x - 15, x1: p.left ? p.x + 15 : p.x + 30 + p.name.length * 17, y0: p.y - 26, y1: p.y + 20 }));
  const regions = (m.regions ?? []).map((r, i) => {
    const water = /\b(sea|ocean|gulf|bay|strait|channel)\b/i.test(r.name);
    const [x, y0, z] = P(r.lon, r.lat);
    let y = y0;
    const half = r.name.length * (water ? 8 : 11.5);
    for (let k = 0; k < 3 && boxes.some((b) => x + half > b.x0 && x - half < b.x1 && y + 20 > b.y0 && y - 20 < b.y1); k++) y += 48;
    const edge = Math.min(x - half - 40, W - 40 - half - x, y - (TALL ? 400 : 150), H - (TALL ? 680 : 230) - y) / 60;
    return { name: r.name, color: r.color, x, y, water, a: z < 1 ? comes(r.at ?? 0.2 + i * 0.2, 0.7, t) * clamp(edge, 0, 1) : 0 };
  });
  const lines = (m.lines ?? []).flatMap((ln, i) => {
    const p = ease(0.6 + i * 0.9, 1.9 + i * 0.9, t);
    if (!ln.label || p < 0.6) return [];
    const mid = ln.points[Math.floor(ln.points.length / 2)];
    const [x, y] = P(mid.lon, mid.lat, 1);
    const tw = ln.label.length * 17 + 60, th = 44;
    // First spot beside the line's middle that is in frame and clear of town names.
    const spots = [[x + 60, y], [x - 60 - tw, y], [x - tw / 2, y - 80], [x - tw / 2, y + 80], [x + 60, y + 70], [x - 60 - tw, y - 70]];
    const clear = ([sx, sy]: number[]) => sx > 40 && sx + tw < W - 40 && sy - th / 2 > (TALL ? 400 : 140) && sy + th / 2 < H - (TALL ? 680 : 230)
      && !boxes.some((b) => sx + tw > b.x0 && sx < b.x1 && sy + th / 2 > b.y0 && sy - th / 2 < b.y1);
    const [sx, sy] = spots.find(clear) ?? spots[0];
    return [{ text: ln.label, x: sx, y: clamp(sy, TALL ? 400 : 140, H - (TALL ? 690 : 240)), color: own(ln, (STYLE[ln.style] ?? STYLE.border).color), a: ease(0.6, 1, p) }];
  });
  return { regions, places, lines };
}
