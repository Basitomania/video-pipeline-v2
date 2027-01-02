// The visual mix: what share of screen time each kind of picture should get, set by the user, and what it is now.
// Used by the script agent (which plans towards it), tools/mix.mjs (set it, see it) and the status page.
//
// A target is a preset, named shares, or both: "corvid", "3d=30, photos=20", "corvid, quotes=5". Shares that are
// not named are filled from the preset ("balanced" when none is named), scaled so the whole makes 100.
// Saved as projects/<p>/visual-mix.json, or visual-mix.json in the pipeline folder for every project without its own.
// With neither, the script agent picks pictures by what the narration says alone, as it did before.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const FILE = "visual-mix.json";

export const KINDS = {
  "3d": { name: "3D scenes", visuals: ["scene3d", "city"] },
  photos: { name: "Archive photos", visuals: ["archive_photo"] },
  maps: { name: "Maps", visuals: ["map", "video"] },
  documents: { name: "Documents and posts", visuals: ["document"] },
  // "board" is the pinboard of films made before it was dropped: it is counted with the cards, and nothing plans one any more.
  data: { name: "Data, timelines, org charts", visuals: ["data_card", "timeline", "org_chart", "board"] },
  footage: { name: "Archive film", visuals: ["footage", "archive_footage"] },
  quotes: { name: "Quote and title cards", visuals: ["quote_card", "title_card"] },
};
export const PRESETS = {
  // Measured on "The REAL Reason the US Still Hasn't Defeated Iran's Regime" (reference/PANAMA-VS-CORVID.md), with the 8% of its
  // pinboard shared out over the rest.
  corvid: { "3d": 53, photos: 13, maps: 13, documents: 12, data: 7, footage: 2, quotes: 0 },
  // Real film is the strongest proof there is, so it is wanted wherever it exists: when more is found the target goes up, and
  // what the archives cannot give goes to the other kinds (fitFilm in archive-film.mjs).
  // What is quoted is shown on its real page (evidence.mjs), so the 4% that quote cards had is with the documents. A card may still
  // stand where there is no page: this is an aim, and nothing is refused for it.
  balanced: { "3d": 27, photos: 18, maps: 18, documents: 19, data: 10, footage: 8, quotes: 0 },
  documents: { "3d": 11, photos: 27, maps: 15, documents: 33, data: 9, footage: 3, quotes: 2 },
};
const ALIAS = { "3d scenes": "3d", scene3d: "3d", photo: "photos", map: "maps", document: "documents", docs: "documents", film: "footage", quote: "quotes", cards: "data" };
export const kindOf = (visual) => Object.keys(KINDS).find((k) => KINDS[k].visuals.includes(visual)) ?? null; // null: a chapter card

// "corvid, 3d=40" -> { preset, set, shares }. Throws with a readable message on anything it cannot use.
export function parseMix(text) {
  let preset = null; const set = {};
  for (const part of String(text).split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^([\w ]+?)\s*[=:]\s*(\d+(?:\.\d+)?)%?$/);
    if (!m) {
      const p = part.toLowerCase();
      if (!PRESETS[p]) throw new Error(`"${part}" is neither a preset (${Object.keys(PRESETS).join(", ")}) nor a share like 3d=30`);
      if (preset) throw new Error(`two presets: ${preset} and ${p}`);
      preset = p; continue;
    }
    const k = ALIAS[m[1].toLowerCase()] ?? m[1].toLowerCase();
    if (/^boards?$/.test(k)) throw new Error("the pinboard is no longer used; give its share to another kind");
    if (!KINDS[k]) throw new Error(`unknown kind "${m[1]}"; use ${Object.keys(KINDS).join(", ")}`);
    set[k] = Number(m[2]);
  }
  if (!preset && !Object.keys(set).length) throw new Error("empty mix; give a preset or shares like 3d=30, photos=20");
  return resolveMix({ preset, set });
}

// Shares saved while there was a pinboard: what it had goes to the others.
export const withoutBoard = ({ board, ...shares }) => (board ? Object.fromEntries(Object.entries(shares).map(([k, v]) => [k, +((v * 100) / (100 - board)).toFixed(1)])) : shares);

// A film's saved target ({ asked, target }, target.json) as it counts today: without a pinboard, and, for a film held to "balanced",
// with the share of quote cards given to the pages they are now shown on. A share you named yourself stays as you set it.
export function savedTarget({ asked, target }) {
  const t = withoutBoard(target), yours = asked?.set ?? {};
  return asked && (asked.preset ?? "balanced") === "balanced" && !("quotes" in yours) && !("documents" in yours) ? { ...t, documents: +(t.documents + t.quotes).toFixed(1), quotes: 0 } : t;
}

export function resolveMix({ preset = null, set: { board: _, ...set } = {} }) {
  const base = PRESETS[preset ?? "balanced"], named = Object.keys(set);
  if (preset && !PRESETS[preset]) throw new Error(`unknown preset "${preset}"`);
  for (const k of named) if (!KINDS[k] || !(set[k] >= 0 && set[k] <= 100)) throw new Error(`bad share ${k}=${set[k]}`);
  const sum = named.reduce((n, k) => n + set[k], 0), rest = Object.keys(KINDS).filter((k) => !named.includes(k));
  const restBase = rest.reduce((n, k) => n + base[k], 0);
  if (sum > 100.5) throw new Error(`the shares add up to ${sum}%, over 100`);
  if (!restBase && sum < 99.5) throw new Error(`the shares add up to ${sum}%, not 100`);
  const shares = Object.fromEntries(Object.keys(KINDS).map((k) => [k, named.includes(k) ? set[k] : +((100 - sum) * base[k] / restBase).toFixed(1)]));
  return { preset, set, shares };
}

// The target for a project: its own file, else the pipeline's default, else null.
export function loadMix(project) {
  for (const [f, from] of [[path.join(path.resolve(project), FILE), "project"], [path.join(root, FILE), "default"]]) {
    if (!fs.existsSync(f)) continue;
    try { return { ...resolveMix(JSON.parse(fs.readFileSync(f, "utf8"))), from, file: f }; }
    catch (e) { throw new Error(`${path.relative(root, f)}: ${e.message}`); }
  }
  return null;
}
export const mixFile = (project) => path.join(project ? path.resolve(project) : root, FILE);
export function saveMix(project, mix) {
  const { preset, set } = mix;
  fs.writeFileSync(mixFile(project), JSON.stringify({ preset, set }, null, 2) + "\n");
}

// ---------------------------------------------------------------- what a video has
// [{ visual, seconds }] -> share of screen time per kind, in percent (chapter cards left out).
export function measure(shots) {
  const t = Object.fromEntries(Object.keys(KINDS).map((k) => [k, 0]));
  for (const s of shots) { const k = kindOf(s.visual); if (k) t[k] += s.seconds; }
  const total = Object.values(t).reduce((a, b) => a + b, 0);
  return { seconds: total, shares: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, total ? (100 * v) / total : 0])) };
}
export const fromTimeline = (tl) => measure(tl.clips.map((c) => ({ visual: c.visual, seconds: c.frames / tl.fps })));

// Before there is a voice: each scene lasts as long as its words take at a calm pace (140 a minute). With `assets`, a shot planned as a
// photo that has a piece of film counts as film, as it does once it is on the timeline.
export function sceneSeconds(scenes, lines) {
  const norm = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter(Boolean);
  const start = {}; let n = 0;
  for (const l of lines) { start[l.id] = n; n += norm(l.text).length; }
  const byId = Object.fromEntries(lines.map((l) => [l.id, norm(l.text)]));
  const at = scenes.map((s) => {
    const w = byId[s.line_id], p = norm(s.starts_at ?? "");
    if (!w) return null;
    const i = p.length ? w.findIndex((_, k) => p.every((x, j) => w[k + j] === x)) : 0;
    return start[s.line_id] + Math.max(0, i);
  });
  const order = at.map((w, i) => [w, i]).filter(([w]) => w !== null).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const secs = scenes.map(() => 0);
  order.forEach(([w, i], k) => { secs[i] = ((k + 1 < order.length ? order[k + 1][0] : n) - w) * 60 / 140; });
  return secs;
}
export const fromScenes = (scenes, lines, assets = {}) => { const s = sceneSeconds(scenes, lines); return measure(scenes.map((x, i) => ({ visual: assets[x.id]?.video && x.visual === "archive_photo" ? "footage" : x.visual, seconds: s[i] }))); };

// Lines for a terminal: kind, target, now, and how far off.
export function mixTable(target, now) {
  return Object.keys(KINDS).map((k) => {
    const n = now?.shares[k], t = target?.shares[k], off = n != null && t != null ? Math.round(n) - Math.round(t) : null;
    return `  ${KINDS[k].name.padEnd(29)}${(t != null ? `${Math.round(t)}%` : "-").padStart(7)}${(n != null ? `${Math.round(n)}%` : "-").padStart(7)}${off ? `   ${off > 0 ? "+" : ""}${off}` : ""}`;
  }).join("\n");
}
