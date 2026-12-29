// The ways to write a film's Shorts. Each Short keeps the name of the one it was written by ("method" in shorts.json), so that
// its length and its opening are judged by the rules it was made for. One without a name is from before there was a choice: "loop".
//
//   why    the default. One odd true thing about a place, asked as a "why" and answered, opening on a map. From what does well in
//          geography Shorts, read from public pages on 28 Dec 2026: on one small channel four clips that only state a fact (28 to
//          39 s) got 2 to 3 thousand views, and eight stories that ask why something odd was done (92 to 105 s) 137 thousand to 2.1
//          million. Another used one template for its hits and its flops alike, so the story counts for more than the form.
//          Views are all that can be seen from outside: not how long people watched, nor whether views were paid for.
//   loop   what the pipeline did until Dec 2026: one turning point in 30 to 45 seconds, whose end runs back into its first line.
//
// To add one: an entry here, and its prompt in tools/script-agent/shorts-prompts.mjs.
export const SIGN_OFF = "Subscribe for the history behind the news.";   // the pipeline puts it on, so nobody has to check or rewrite it
export const METHODS = {
  why: {
    name: "One odd why", about: "60 to 100 seconds. Asks why something odd happened, answers it, and opens on a map.",
    length: { min: 60, max: 100 }, over: 13,   // seconds kept free, because the voice runs 12 to 18% over the estimate
    most: 6, count: () => 6, least: 5,         // least: with no number asked for, it may write this many if the facts hold no more good stories
    work: 1.5,                                 // against "loop", whose cost was measured: more words and pictures (a guess until one is run)
    map: true, asks: true, signOff: SIGN_OFF,
  },
  loop: {
    name: "One turning point", about: "30 to 45 seconds. One scene, whose ending runs back into its first line.",
    length: { min: 30, max: 45 }, over: 5, most: 5, count: (lines) => Math.min(5, Math.max(3, Math.round(lines / 40))), work: 1,
  },
};
export const DEFAULT_METHOD = "why";
export const methodOf = (s) => (s?.method && Object.hasOwn(METHODS, s.method) ? METHODS[s.method] : METHODS.loop);
// The look of a Short's maps ("maps" in shorts.json). None: as in the film, so that the two look like one piece of work. "film" turns
// bright ones it brought itself dark; "bright" makes all of them daylight maps.
export const MAPS = ["film", "bright"];
export function mapLook(s, scene) {
  const plain = methodOf(s).map && scene.from ? { label: "" } : {};   // the heading a map had in the film is about the film
  return scene.map ? { ...scene, map: { ...scene.map, ...(s.maps ? { bright: s.maps === "bright" } : {}), ...plain } } : scene;
}
// How many: { count, least } from what was asked for. Throws with a readable message.
export function countFor(method, asked, lines) {
  const m = Object.hasOwn(METHODS, method) && METHODS[method]; if (!m) throw new Error(`No way of writing Shorts called "${method}". There are: ${Object.keys(METHODS).join(", ")}`);
  if (asked === undefined || asked === null || asked === "") { const count = m.count(lines); return { count, least: Math.min(count, m.least ?? count) }; }
  const n = Number(asked); if (!(Number.isInteger(n) && n >= 1 && n <= m.most)) throw new Error(`1 to ${m.most} Shorts: a few strong ones, not many thin ones`);
  return { count: n, least: n };
}
export const isSignOff = (s, l) => !!methodOf(s).signOff && (!!l.sign_off || l.text.trim() === methodOf(s).signOff);   // still it when you gave it other words
// The last line of a Short whose method has one, over the map it opened on: the end runs back into the start. Putting it on twice changes nothing.
export function signOff(s) {
  const m = methodOf(s); if (!m.signOff || s.lines.some((l) => isSignOff(s, l))) return s;
  const id = `${s.id}-L${s.lines.length + 1}`, first = s.scenes[0];
  s.lines.push({ id, text: s.signed ?? m.signOff, fact_ids: [], sign_off: true });
  if (first) s.scenes.push({ ...structuredClone(first), line_id: id, starts_at: "", on_screen_text: [] });
  return s;
}
// The same Short without it, for whoever reads the story. Words you gave it yourself stay with the Short, and are put back with it.
export function unsigned(s) {
  const last = s.lines.filter((l) => isSignOff(s, l)), gone = last.map((l) => l.id); if (!gone.length) return s;
  Object.defineProperty(s, "signed", { value: last[0].text, enumerable: false, configurable: true });
  s.lines = s.lines.filter((l) => !gone.includes(l.id)); s.scenes = s.scenes.filter((c) => !gone.includes(c.line_id)); return s;
}
