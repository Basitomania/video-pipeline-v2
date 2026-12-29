// The words beside a photo or a page. Most photos have none: the subtitles carry what is said, and the sources are in the
// description. A photo gets one plain line when a viewer needs it: who somebody is, the first time they are seen, and what a
// picture really shows when it could be taken for the event and is not. A page gets its own name.
//
// The planner is asked for this (run.mjs), and each of its photos and pages says so: { "one_label": true }. A film planned
// before (Dec 2026) has none of these, and keeps its words.
const norm = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// "John Hay" and "John Hay, US Secretary of State" name one person; "House of Commons, 1961" is not just the House of Commons.
const about = (s) => { const [head, ...rest] = String(s).split(","); return norm(/\d/.test(rest.join(",")) ? s : head); };
const isQuote = (s) => /^["“'‘]/.test(String(s).trim());
export const PHOTOS = ["archive_photo", "archive_footage"], hasLabel = (visual) => visual === "document" || PHOTOS.includes(visual);

// A new plan's words, held to the rule, in the order of the film. Quoted words stay with their page: they are what is set in type
// until the page is here.
export function plainLabels(scenes) {
  const seen = new Set();
  return scenes.map((s) => {
    const words = s.on_screen_text ?? []; if (!s.one_label || !words.length) return s;
    if (s.visual === "document") { const name = words.find((w) => !isQuote(w)); return { ...s, on_screen_text: words.filter((w) => isQuote(w) || w === name) }; }
    if (!PHOTOS.includes(s.visual)) return s;
    const one = words.find((w) => !isQuote(w)), again = !one || seen.has(about(one)); if (one) seen.add(about(one));
    return { ...s, on_screen_text: again ? [] : [one] };
  });
}
// What is over the rule in a film as it stands: advice, for your own words too.
export function labelNotes(scenes) {
  const seen = {}, many = [], twice = [];
  for (const s of scenes) {
    if (!PHOTOS.includes(s.visual)) continue; const words = s.on_screen_text ?? [];
    if (words.length > 1) many.push(s.id); else if (words.length) { const k = about(words[0]); if (seen[k]) twice.push(`${s.id} (as ${seen[k]})`); seen[k] ??= s.id; }
  }
  const few = (l) => `${l.slice(0, 6).join(", ")}${l.length > 6 ? ` and ${l.length - 6} more` : ""}`;
  return [...(many.length ? [{ id: many[0], text: `${many.length === 1 ? "One photo has" : `${many.length} photos have`} more than one line on them: ${few(many)}. Most need none` }] : []), ...(twice.length ? [{ id: twice[0].split(" ")[0], text: `The same words stand under a photo again: ${few(twice)}` }] : [])];
}
