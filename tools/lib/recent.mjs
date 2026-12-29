// What happened lately was filmed, and the film is often free: armed forces, governments and the UN publish theirs. A film about 1971
// that ends in this year's news (Dec 2026) looked for film ten times, and every time for 1971.
//
//   the film search  is told which lines tell of the last years, and looks for those events first (film.mjs)
//   the checks       say when none of those shots shows real film and nobody looked for it (recentNotes)
import fs from "node:fs";
import path from "node:path";

export const RECENT = 10;   // years
const J = (f, none) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : none);
const years = (t) => [...String(t ?? "").matchAll(/(?<!\d)(1[5-9]\d\d|20\d\d)(?!\d)/g)].map((m) => +m[1]);
export const since = (now = new Date().getFullYear()) => now - RECENT;
// The lines that tell of the last years: such a year is in their words, and no earlier one; or, where they name no year, every fact
// they rest on is from then. A year still to come is a plan or a deadline, and nobody filmed it.
export function recentLines(lines, facts, now = new Date().getFullYear()) {
  const when = Object.fromEntries((facts ?? []).map((f) => [f.id, years(f.when)])), late = (l) => l.length > 0 && l.every((y) => y >= since(now) && y <= now);
  return lines.filter((l) => { const own = years(l.text), dated = (l.fact_ids ?? []).map((id) => when[id] ?? []); return own.length ? late(own) : dated.length > 0 && dated.every(late); });
}
// What the film search is told about them; nothing for a film that stays in the past.
export const lateRule = (late, now) => (late.length ? `- Some lines tell of the last years (since ${since(now)}): ${late.map((l) => l.id).join(", ")}. That was filmed, and armed forces, governments, parliaments and the UN publish much of theirs free. Name at least one subject for these lines, ahead of the older ones, with the year of the event in years, and with the words such a body would use for it (the ship, the exercise, the operation, the place).
` : "");
const SHOWS = new Set(["archive_photo", "map", "city", "data_card", "quote_card", "title_card", "timeline", "scene3d"]);   // a page stays: it is what was said, on paper
export function recentNotes(project, now) {
  const P = (...a) => path.join(project, ...a); if (fs.existsSync(P("short.json")) || J(P("published.json"), {}).film?.up) return [];
  const scenes = J(P("scenes.json"), { scenes: [] }).scenes, assets = J(P("assets", "assets.json"), {}), late = new Set(recentLines(J(P("lines.json"), []), J(P("facts.json"), {}).facts, now).map((l) => l.id));
  const there = scenes.filter((s) => late.has(s.line_id)), film = (s) => s.visual === "archive_footage" || !!s.footage_film || !!assets[s.id]?.video, could = there.filter((s) => SHOWS.has(s.visual));
  const looked = (J(P("archive-film.json"), {}).subjects ?? []).some((s) => s.line_ids?.some((id) => late.has(id)) && s.years?.[1] >= since(now));
  if (!could.length || there.some(film) || looked) return [];
  const ids = could.map((s) => s.id); return [{ id: ids[0], text: `${ids.length === 1 ? "One shot tells" : `${ids.length} shots tell`} of the last ${RECENT} years without real film, and none was looked for: ${ids.slice(0, 6).join(", ")}${ids.length > 6 ? ` and ${ids.length - 6} more` : ""}. Film by armed forces, governments and the UN is often free: look on Wikimedia Commons` }];
}
