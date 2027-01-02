// How much 3D a video of a given length can carry, and which view each staged scene gets. A long film needs more
// different pictures, not the same ones more often, so the number of scenes is tied to what the sets can show:
//   wanted   the scenes that would fill the 3D share of the visual mix at this length
//   looks    the different pictures the sets can give (tools/render3d/clips.mjs: views, and day or night)
// When wanted is more than looks, the share is lowered and the rest of the mix takes the time; nothing is repeated.
import { SETS, pageShot } from "../render3d/clips.mjs";
import { KINDS } from "./mix.mjs";
import { backed } from "./real3d.mjs";

const SCENE = 7;               // seconds a scene lasts on average (measured on Panama), until the real plan is known
const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// Views of every set, twice where it can be shown by day and by night or in two states, plus the study's real page.
// A set built for one story gives another film nothing, nor does one that was rebuilt from nothing real. `sets`: those a film may be given (offered, real3d.mjs).
const anywhere = (sets) => Object.values(sets ?? Object.fromEntries(Object.entries(SETS).filter(([, v]) => backed(v)))).filter((s) => !s.only);
export const looks = (sets) => anywhere(sets).reduce((n, s) => n + Object.keys(s.views).length * (s.options?.time || s.states ? 2 : 1) + (s.page ? 1 : 0), 0);
export const viewsOf = (set) => Object.keys(SETS[set].views);

// Can the sets fill this 3D share over this many seconds? `cities` are aerials of real streets, each its own picture.
export function cover(share, seconds, { sceneLen = SCENE, cities = 0, sets } = {}) {
  const wanted = Math.round((share / 100) * seconds / sceneLen), staged = Math.min(Math.max(0, wanted - cities), looks(sets));
  const possible = Math.min(wanted, staged + cities);
  return { wanted, cities, staged, looks: looks(sets), of: anywhere(sets).length, short: wanted - possible, share: wanted > possible ? +((100 * possible * sceneLen) / seconds).toFixed(1) : share };
}

// The mix as this length allows: the 3D share lowered if it must be, the other kinds scaled up to fill the time.
export function fitMix(mix, seconds, opts) {
  const c = cover(mix.shares["3d"], seconds, opts);
  if (!c.short) return { ...mix, cover: c };
  const k = (100 - c.share) / (100 - mix.shares["3d"]);
  return { ...mix, shares: Object.fromEntries(Object.keys(KINDS).map((n) => [n, n === "3d" ? c.share : +(mix.shares[n] * k).toFixed(1)])), cover: c };
}
export const coverLine = (c, minutes) => `3D at ${Math.round(minutes)} min: ${c.wanted} scenes wanted${c.cities ? ` (${c.cities} city aerials)` : ""}, ${c.looks} different looks from ${c.of} ${c.of === 1 ? "set" : "sets"} rebuilt from real evidence. `
  + (c.short ? `${c.short} too few, so 3D is planned at ${Math.round(c.share)}% instead of repeating pictures. Scenes rebuilt from real photos or film of this story would raise it.` : "Enough, without repeating one.");

// Another town is another picture, whatever the camera.
const whereOf = (x) => (SETS[x.set]?.where && x.lon != null ? `${Number(x.lon).toFixed(2)},${Number(x.lat).toFixed(2)}` : "");
// What a staged scene looks like; two scenes with the same look show the same picture.
export const lookOf = (x) => [x.set, pageShot(x) ? `page ${x.paper}` : x.view ?? "wide", x.style ?? x.ship ?? "", x.crowd ?? "", x.time ?? "", x.variant ?? 0, whereOf(x), ...(x.state ? [x.state, x.land ?? ""] : [])].join("|");

const AGAIN = 180;             // seconds before a view may come back, and then only by the other light or with other people
const RUN = 25;                // scenes starting closer than this count as one stretch; a set fills at most two in a row

// Gives every staged scene its own view. `list`: [{ scene_id, at (seconds), scene3d }], in any order. The planner's choice
// stands unless that view was already used; then the scene gets one that was not. A street or harbour in a new place
// becomes another street or harbour (variant); the same place keeps its own. What cannot be shown without repeating is
// left out, and `say` hears why.
// `sets`: those the film may be given, with the views it may use; a set you chose yourself is not among them, and keeps all of its own.
export function assignViews(list, say = () => {}, sets = SETS) {
  const used = new Map(), places = new Map(), out = [];
  for (const item of [...list].sort((a, b) => a.at - b.at)) {
    const x = { ...item.scene3d }, set = sets[x.set] ?? SETS[x.set], last = out.slice(-2);
    if (last.length === 2 && last.every((l) => l.scene3d.set === x.set) && item.at - last[1].at < RUN && last[1].at - last[0].at < RUN) { say(item.scene_id, `a third ${x.set} in a row`); continue; }
    if (set.varies) {
      const kind = `${x.set}|${x.style ?? x.ship ?? x.land ?? ""}`, here = `${kind}|${norm(x.place)}`;
      if (!places.has(here)) places.set(here, [...places.keys()].filter((k) => k.startsWith(`${kind}|`)).length);
      if (places.get(here)) x.variant = places.get(here);
    }
    const face = set.states ? `${x.set} ${x.state}` : `${x.set}${whereOf(x)}`, seen = (v) => used.get(`${face}|${v}`) ?? [];
    if (pageShot(x)) {
      if (!seen(`page ${x.paper}`).length) { used.set(`${face}|page ${x.paper}`, [item.at]); out.push({ ...item, scene3d: x }); continue; }
      delete x.shot; delete x.paper; // that page was shown: the room instead
    }
    const all = Object.keys(set.views), asked = set.views[x.view] ? x.view : set.views.wide ? "wide" : all[0], from = all.indexOf(asked);
    const turn = [...all.slice(from), ...all.slice(0, from)].filter((v) => !set.needs?.[v] || set.needs[v](x));
    let view = turn.find((v) => !seen(v).length);
    if (!view && set.options?.time) view = turn.find((v) => seen(v).length < 2 && item.at - seen(v)[0].at >= AGAIN && seen(v).every((s) => s.look !== lookOf({ ...x, view: v, variant: 0 })));
    if (!view) { say(item.scene_id, `every view of the ${x.set} that suits it has been used`); continue; }
    if (view !== asked) say(item.scene_id, `${x.set} ${asked} ${seen(asked).length ? "was already shown" : "does not suit this scene"}: ${view} instead`, true);
    x.view = view;
    used.set(`${face}|${view}`, [...seen(view), { at: item.at, look: lookOf({ ...x, variant: 0 }) }]);
    out.push({ ...item, scene3d: x });
  }
  return out;
}

// Scenes of a finished plan that show the same 3D picture: [[id, id], ...].
export function repeats(clips) {
  const by = new Map();
  for (const c of clips) if (c.scene3d) { const k = lookOf(c.scene3d); by.set(k, [...(by.get(k) ?? []), c.id]); }
  return [...by.values()].filter((v) => v.length > 1);
}
