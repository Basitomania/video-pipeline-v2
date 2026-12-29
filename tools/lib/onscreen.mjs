// Everything a scene writes on screen: names, numbers, dates, labels, borders, quotations. The narration is checked line by
// line; this is the same for the pictures. Two checks share it:
//   - a free one, here: every item rests on facts that exist, and its numbers and quotations are in them
//   - a paid one by Claude (tools/script-agent/onscreen.mjs), which reads each item against its facts; its answers are
//     kept in onscreen.json and hold for exactly the words that were checked
// Either can be wrong about something true that the fact sheet does not say. You can then say it is right, and why: that is
// kept apart, in onscreen-right.json, and holds for the same words only.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { numbersIn } from "./shorts.mjs";

const J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const flat = (s) => String(s ?? "").toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
export const TEXT = new Set(["archive_photo", "archive_footage", "document", "map", "title_card", "data_card", "quote_card", "timeline"]); // the shots that draw on_screen_text

// [{ path, kind, text, claim, at? }]: each thing the viewer reads or sees drawn. `claim` is true for what must rest on a fact: any
// number, and labels, borders, links and quotations whatever they say. `at` is context for the checker. A path leads to the
// words in the scene ("map.lines.0.label"), so a correction can be put there.
// `pinned` is what earlier shots put on the evidence board (pinnedBefore), so a string to one of those can be named.
export function shown(s, pinned = {}) {
  if (s.visual === "chapter_card") return [{ path: "title", kind: "chapter title", text: s.title, claim: false }];
  const out = [], add = (path, kind, text, claim = false, at) => { const t = String(text ?? "").trim(); if (t || at) out.push({ path, kind, text: t, claim: claim || numbersIn(t).size > 0, ...(at ? { at } : {}) }); };
  const maps = s.visual === "map" && s.map, city = s.visual === "city" && s.city, set = s.visual === "scene3d" && s.scene3d, org = s.visual === "org_chart" && s.org, board = s.visual === "board" && s.board;
  if (TEXT.has(s.visual)) (s.on_screen_text ?? []).forEach((t, i) => add(`on_screen_text.${i}`, "text", t, s.visual !== "title_card"));
  if (s.visual === "document" || (s.visual === "quote_card" && s.quote)) add("quote", "quotation marked on the page", s.quote, true);
  if (s.post_url) add("post_quote", "quotation marked in a social post", s.post_quote, true);
  if (maps) {
    const when = maps.year ? `a map of ${maps.year}` : "a present-day map";
    add("map.label", "map title", maps.label);
    (maps.places ?? []).forEach((p, i) => add(`map.places.${i}.name`, "place name on a map", p.name, false, `at ${p.lat}, ${p.lon}`));
    (maps.regions ?? []).forEach((p, i) => add(`map.regions.${i}.name`, "state or region label on a map", p.name, true, when));
    (maps.lines ?? []).forEach((l, i) => add(`map.lines.${i}.label`, `${l.style} drawn on a map`, l.label, true, `${when}; a ${l.style} through ${l.points.map((p) => `${p.lat},${p.lon}`).join(" > ")}`));
    (maps.fills ?? []).forEach((f, i) => (f.strip ? add(`map.fills.${i}.label`, "strip of land marked on a map", f.label, true, `${when}; a strip ${f.strip.miles} miles wide along ${f.strip.points.map((p) => `${p.lat},${p.lon}`).join(" > ")}${f.strip.without?.length ? `, with the land around ${f.strip.without.map((w) => w.name).join(" and ")} cut out of it` : ""}${f.ends ? `; its colour goes when the narrator says "${f.ends}"` : ""}`)
      : add(`map.fills.${i}.label`, "country filled in on a map", f.label, !!maps.year, `${when}; filled with today's borders: ${f.countries.join(", ")}${f.without?.length ? `, with ${f.without.map((w) => w.name).join(" and ")} left out of the colour` : ""}`)));
    // A visit to the one map (lib/onemap.mjs). Who holds what is not words that could be corrected here: it is in the film's list.
    if (maps.moment) { add("map.moment.date", "date over a map", maps.moment.date, true); add("map.moment.event", "what happened on that date, over a map", maps.moment.event, true); if (maps.moment.holds?.length) add("map.moment.holds", "who holds which land from that date on, shown by its colour", maps.moment.holds.join("; "), true, `${when}; countries are filled with today's borders`); }
    (maps.arrows ?? []).forEach((a, i) => add(`map.arrows.${i}`, "arrow on a map", `${a.from} > ${a.to}`, true));
  }
  if (city) { add("city.date", "date stamp on a city view", city.date, true); add("city.place", "place stamp on a city view", city.place, true); add("city.label", "label on a city view", city.label, true, city.glow ? "marked as the exact spot of the event" : undefined); }
  if (set) { add("scene3d.date", "date stamp on a reconstruction", set.date, true); add("scene3d.place", "place stamp on a reconstruction", set.place, true); add("scene3d.figure", "figure over a reconstruction", set.figure, true); (set.lines ?? []).forEach((l, i) => add(`scene3d.lines.${i}`, "line under the figure", l, true)); }
  if (org) {
    const name = Object.fromEntries(org.nodes.map((n) => [n.id, n.label]));
    add("org.title", "heading of an org chart", org.title);
    org.nodes.forEach((n, i) => { add(`org.nodes.${i}.label`, "box in an org chart", n.label, true, n.parent ? `answers to or acts for ${name[n.parent]}${n.link === "dashed" ? ", drawn as a contested or irregular link" : ""}` : undefined); add(`org.nodes.${i}.sub`, "role in an org chart", n.sub, true, `of ${n.label}`); add(`org.nodes.${i}.link_label`, "words on an org chart link", n.link_label, true, `between ${n.label} and ${name[n.parent] ?? "the top"}`); });
  }
  if (board) {
    const item = { ...pinned, ...pins(board) };
    (board.add ?? []).forEach((i, k) => add(`board.add.${k}.text`, { tag: "place and date tag on the board", photo: "caption under a photo on the board", card: "card on the board", note: "note on the board" }[i.kind] ?? "item on the board", i.text, i.kind !== "note"));
    (board.links ?? []).forEach((l, k) => { const [a, b] = Array.isArray(l) ? l : [l.a, l.b]; add(`board.links.${k}`, "string joining two items on the board", `${item[a] ?? a} — ${item[b] ?? b}`, true); });
  }
  return out;
}

const pins = (board) => Object.fromEntries((board.add ?? []).map((i) => [i.id, i.text.replace(/\n/g, " ")]));
// What is already on the evidence board when each shot comes: { scene id: { item id: text } }. The board fills up over the film.
export function pinnedBefore(scenes) { const out = {}; let on = {}; for (const s of scenes) if (s.visual === "board" && s.board) { out[s.id] = on; on = { ...on, ...pins(s.board) }; } return out; }

// The facts a scene names for what it shows, wherever it names them.
export const refsOf = (s) => [...new Set([...(s.fact_ids ?? []), ...(s.visual === "org_chart" ? s.org?.fact_ids ?? [] : []), ...(s.visual === "map" ? [...(s.map?.lines ?? []), ...(s.map?.fills ?? []), s.map?.moment ?? {}].flatMap((x) => x.fact_ids ?? []) : [])])];
// Changes when the words on screen, the line under them or the facts change: then the check no longer holds.
export const markOf = (s, line) => crypto.createHash("sha256").update(JSON.stringify([shown(s).map((i) => [i.path, i.text, i.at ?? ""]), refsOf(s), line?.text ?? "", line?.fact_ids ?? []])).digest("hex").slice(0, 16);

// The cards between chapters, which carry only a title. They are no scenes of scenes.json, but they are read by the checker too.
export const cardsOf = (chapters = []) => chapters.map((c) => ({ id: `${c.id}-CARD`, visual: "chapter_card", chapter: c.id, title: c.title }));
export const markFor = (s, line) => (s.visual === "chapter_card" ? s.title : markOf(s, line));

const at = (o, keys) => keys.reduce((x, k) => x?.[k], o);
// Puts the checker's corrections in, where the words are still the ones it corrected.
export function applyFixes(scenes, fixes = []) {
  return scenes.map((s) => {
    const mine = fixes.filter((f) => f.at === s.id); if (!mine.length) return s;
    const next = structuredClone(s);
    for (const f of mine) { const keys = f.path.split("."), last = keys.pop(), box = at(next, keys); if (box && typeof box[last] === "string" && box[last].trim() === f.was) box[last] = f.now; }
    return next;
  });
}

// "$25 million" and "25,000,000" are the same number.
const BIG = { thousand: 1e3, million: 1e6, billion: 1e9 };
function amounts(text) { const t = String(text).replace(/(\d),(?=\d{3})/g, "$1"); return [...t.matchAll(/(\d+(?:\.\d+)?)\s*(thousand|million|billion)/gi)].map((m) => [+m[1], Math.round(+m[1] * BIG[m[2].toLowerCase()])]); }
function strange(text, ground) {
  const known = new Set([...numbersIn(ground), ...amounts(ground).map(([, n]) => n)]), big = Object.fromEntries(amounts(text));
  return [...numbersIn(text)].filter((n) => n > 2 && !known.has(n) && !(big[n] && known.has(big[n])));
}
const words = (f) => `${f.claim} ${f.evidence} ${f.when} ${f.note}`;

export const loadScreen = (project) => { const f = path.join(project, "onscreen.json"); return fs.existsSync(f) ? J(f) : { checked: {}, fixes: [] }; };
export const BAD = new Set(["overstated", "unsupported", "wrong"]);

// ---------------------------------------------------------------- what you said is right
// [{ scene, path, text, mark, why, at }]. Found by its words (the mark), not its shot's number, which a new plan may change.
// The spoken lines keep theirs the same way in script-right.json ({ line, ... }, see checkLine in edit.mjs).
const rightFile = (project, of) => path.join(project, `${of}-right.json`);
export const loadRight = (project, of = "onscreen") => (fs.existsSync(rightFile(project, of)) ? J(rightFile(project, of)) : []);
export const saveRight = (project, list, of = "onscreen") => { const f = rightFile(project, of); if (!list.length) { fs.rmSync(f, { force: true }); return; } fs.writeFileSync(`${f}.tmp`, JSON.stringify(list, null, 1)); fs.renameSync(`${f}.tmp`, f); };
export const isRight = (right, path, mark) => right.find((r) => r.path === path && r.mark === mark);

// What is wrong with the words on screen, without asking anyone: [{ id, level, text, path?, item? }], which scenes Claude has
// not read as they now stand, and what would be listed if you had not said it is right. A note with a path can be answered so.
// The free part looks at what must rest on a fact; a verdict of Claude's counts for anything it read, a chapter's title included.
export function checkScreen(scenes, lines, facts, saved = { checked: {} }, right = [], chapters = [], sources = []) {
  const byId = Object.fromEntries(facts.map((f) => [f.id, f])), line = Object.fromEntries(lines.map((l) => [l.id, l])), notes = [], unread = [], bare = [], settled = [], pinned = pinnedBefore(scenes);
  // A page says its own name and date, which are those of its source: "The Port Gazette, 9 May 1911" is no claim of the film's.
  const pageNames = (s, ids) => sources.filter((x) => s.source_ids?.includes(x.id) || ids.some((id) => byId[id]?.source_ids?.includes(x.id))).map((x) => `${x.title} ${x.publisher ?? ""} ${String(x.url ?? "").replace(/[^\p{L}\p{N}]+/gu, " ")}`).join(" ");
  for (const s of [...cardsOf(chapters), ...scenes]) {
    const items = shown(s, pinned[s.id]), claims = items.filter((i) => i.claim), l = line[s.line_id], mark = markFor(s, l), done = saved.checked?.[s.id], read = done?.mark === mark ? done.items : null, own = refsOf(s);
    if (!claims.length && !read) continue;
    const add = (i, level, text) => { const yes = isRight(right, i.path, mark), item = (i.text || i.kind).replace(/\n/g, " "); if (yes) settled.push({ id: s.id, path: i.path, item, why: yes.why, at: yes.at }); else notes.push({ id: s.id, level, text, path: i.path, item }); };
    const unknown = own.filter((id) => !byId[id]);
    if (unknown.length) notes.push({ id: s.id, level: "fail", text: `rests on ${unknown.join(", ")}, which is not in the fact sheet` });
    if (!read) { unread.push(s.id); if (!own.length) bare.push(s.id); }
    for (const i of items) {
      const v = read?.find((r) => r.path === i.path);
      if (v && BAD.has(v.verdict)) { add(i, "fail", `${s.visual === "chapter_card" ? `The title of chapter ${s.chapter}, ` : ""}“${i.text || i.kind}” is ${v.verdict}: ${v.issue}${v.fix ? `${/[.!?]$/.test(v.issue) ? "" : "."} Say: “${v.fix}”` : ""}${s.visual === "chapter_card" ? ". It is in outline.json; then rebuild with --from report" : ""}`); continue; }
      if (!i.claim || /\.(links|arrows)\./.test(i.path)) continue; // its two ends are looked at themselves
      const ids = [...new Set([...own, ...(v?.fact_ids ?? []), ...(l?.fact_ids ?? [])])], ground = `${ids.map((id) => byId[id]).filter(Boolean).map(words).join(" ")} ${l?.text ?? ""} ${s.visual === "document" ? pageNames(s, ids) : ""}`;
      const odd = strange(i.text, ground); if (!odd.length) continue;
      const where = facts.filter((f) => odd.every((n) => !strange(String(n), words(f)).length)).map((f) => f.id).slice(0, 3);
      add(i, "warn", `${odd.join(", ")} in “${i.text.replace(/\n/g, " ")}” is in none of its facts${where.length ? `; it is in ${where.join(", ")}` : ""}`);
    }
  }
  return { notes, unread, bare, settled };
}
