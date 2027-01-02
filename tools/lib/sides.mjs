// The sides of a story, each in one colour through the whole film: on maps, cards, charts and the thumbnail. A viewer who has once
// learned that blue is Panama should never have to learn it again.
//
//   outline.json  "sides": [{ "name": "Panama", "countries": ["Panama"], "also": ["Panama City", "Panamanian"] }, ...]
//   film.json     "sides": the same list, yours instead of the outline's; "color" picks one by hand; [] turns it off
//
// The colour comes from the order of the list, never from the scene planner, so no scene can give a side another one. The rest of
// the picture then keeps off the colours that are taken. A film without sides is drawn as it always was.
import fs from "node:fs";
import path from "node:path";

// In the order they are given out. Any two can be told apart by a colour-blind viewer too (violet could not, next to blue), and gold
// comes last because the channel's own rules and titles are gold. The shades are in remotion/src/theme.ts (SIDE).
export const COLORS = ["red", "blue", "green", "gold"];
export const PLAIN = "plain";   // nobody's: what is on a map in a film with sides and belongs to none of them

const J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const plain = (s) => ` ${String(s ?? "").toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

// Each side with its colour. A colour chosen by hand is kept free for it; one that is unknown or taken twice counts as not chosen.
export function withColors(list = []) {
  const chosen = list.map((s, i) => (COLORS.includes(s.color) && list.findIndex((x) => x.color === s.color) === i ? s.color : null)), free = COLORS.filter((c) => !chosen.includes(c));
  return list.slice(0, COLORS.length).map((s, i) => ({ name: s.name, countries: s.countries ?? [], also: s.also ?? [], color: chosen[i] ?? free.shift() }));
}
const raw = (project) => {
  const own = path.join(project, "film.json"), plan = path.join(project, "outline.json");
  return (fs.existsSync(own) ? J(own).sides : null) ?? (fs.existsSync(plan) ? J(plan).sides : null) ?? [];
};
// One side alone is not a contest, and colours nothing.
export const sidesOf = (project) => { const list = raw(project).filter((s) => s?.name); return list.length > 1 ? withColors(list) : []; };

// The one side a text is about, or null: nobody is named, or more than one is. The longest name wins where one holds another
// ("United States of Colombia" is not the United States), if both are known.
export function sideIn(text, sides) {
  const t = plain(text), hits = [];
  for (const s of sides) for (const n of new Set([s.name, ...s.countries, ...s.also].map(plain))) {
    if (!n.trim()) continue;
    for (let i = t.indexOf(n); i >= 0; i = t.indexOf(n, i + 1)) hits.push({ s, from: i, to: i + n.length });
  }
  const own = hits.filter((h) => !hits.some((k) => k !== h && k.from <= h.from && k.to >= h.to && k.to - k.from > h.to - h.from));
  const who = new Set(own.map((h) => h.s));
  return who.size === 1 ? own[0].s : null;
}
const colorIn = (text, sides) => sideIn(text, sides)?.color ?? PLAIN;

// A fill belongs to the side its countries belong to, whatever its label says; one that covers two sides is nobody's. Nobody's fill
// may be given a colour by hand that no side has, where a map must tell such countries apart: { "countries": [...], "mark": "green" }.
export function fillColor(f, sides) {
  const own = (f.countries ?? (f.country ? [f.country] : [])).map((c) => sideIn(c, sides));
  if (own.length && own.every(Boolean) && new Set(own).size === 1) return own[0].color;
  if (COLORS.includes(f.mark) && !sides.some((s) => s.color === f.mark)) return f.mark;
  return own.length ? PLAIN : colorIn(f.label, sides);
}
// A map with its sides' colours on it. An arrow has the colour of whoever sets out; a line that of the one side its label names.
export function colorMap(map, sides) {
  if (!sides.length || !map) return map;
  const at = Object.fromEntries((map.places ?? []).map((p) => [p.name, colorIn(p.name, sides)])), list = (k, f) => (map[k] ? { [k]: map[k].map((x) => ({ ...x, color: f(x) })) } : {});
  return { ...map, ...list("places", (p) => at[p.name]), ...list("arrows", (a) => at[a.from] ?? PLAIN), ...list("regions", (r) => colorIn(r.name, sides)), ...list("lines", (l) => colorIn(l.label, sides)), ...list("fills", (f) => fillColor(f, sides)) };
}
// What waits for its words: a place, a name or an arrow with `say` comes in as those words are spoken (`at`, in seconds); without, in turn from the start.
export function asSaid(map, timeSay) {
  const on = (x) => { const at = x.say ? timeSay(x.say) : null; return at == null ? x : { ...x, at }; };
  return map && { ...map, ...Object.fromEntries(["places", "regions", "arrows"].filter((k) => map[k]).map((k) => [k, map[k].map(on)])) };
}
// The colour of each line of a card, or of its figure when only the words under it say whose it is.
export function tints(text, sides) {
  if (!sides.length || !text?.length) return {};
  const each = text.map((s) => sideIn(s, sides)?.color ?? null), nobody = sides.some((s) => s.color === "gold") ? PLAIN : null;   // gold is the usual, unless it is a side's
  return { tints: [each[0] ?? sideIn(text.join(" . "), sides)?.color ?? nobody, ...each.slice(1)] };
}
// The thumbnail's colour: the side it shows. Failing that its own choice, or another if that belongs to a side it does not show.
export function thumbColor(asked, about, sides) {
  if (!sides.length) return asked ?? "red";
  const own = about.map((t) => sideIn(t, sides)).find(Boolean); if (own) return own.color;
  const taken = sides.map((s) => s.color); return !taken.includes(asked ?? "red") ? asked ?? "red" : ["gold", "red"].find((c) => !taken.includes(c)) ?? PLAIN;
}

// ---------------------------------------------------------------- what to say about it
// The list as it was written, and what it looks like in the film: advice, like the rest of the plan's checks.
export function sideNotes(project, clips = []) {
  const list = raw(project).filter((s) => s?.name), sides = sidesOf(project), out = [], names = {};
  if (list.length === 1) out.push({ text: `Only one side is listed (${list[0].name}), so nothing is coloured: name the others too, or leave the list out` });
  if (list.length > COLORS.length) out.push({ text: `${list.length} sides, and there are ${COLORS.length} colours: ${list.slice(COLORS.length).map((s) => s.name).join(", ")} ${list.length - COLORS.length === 1 ? "has" : "have"} none` });
  for (const s of list) if (s.color && !COLORS.includes(s.color)) out.push({ text: `${s.name}: "${s.color}" is not one of ${COLORS.join(", ")}, so it got another` });
  list.forEach((s, i) => { const k = list.findIndex((x) => x.color && x.color === s.color); if (COLORS.includes(s.color) && k < i) out.push({ text: `${s.name} and ${list[k].name} both ask for ${s.color}, so ${s.name} got another` }); });
  for (const s of sides) for (const n of [s.name, ...s.countries, ...s.also].map(plain)) { if (names[n] && names[n] !== s.name) out.push({ text: `"${n.trim()}" stands under both ${names[n]} and ${s.name}, so it is coloured for neither` }); names[n] ??= s.name; }
  if (sides.length) return out;
  // Without a list nothing keeps the colours the same: say so when a country does change.
  // Within one shot that is a change of hands, and meant; from one shot to the next it is an accident.
  const seen = {};
  for (const c of clips) for (const [n, color] of Object.entries(Object.fromEntries((c.map?.fills ?? []).flatMap((f) => (f.countries ?? []).map((n) => [n, f.color]))))) {
    if (seen[n] && seen[n].color !== color && !seen[n].told) { seen[n].told = true; out.push({ id: c.id, text: `${n} is ${color} here and was ${seen[n].color} in ${seen[n].id}: list the sides (film.json, "sides") and each keeps its colour` }); }
    seen[n] ??= { color, id: c.id };
  }
  return out;
}
