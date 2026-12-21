// Shorts (9:16) made from a film's checked facts: projects/<p>/shorts.json holds their words and scenes, written by the
// script agent or by hand. Shared by the script agent (which checks what it wrote) and tools/shorts.mjs (which builds them).
//
// { "shorts": [{ "id": "S1", "title", "caption", "hashtags": ["#Panama"], "why",
//     "lines":  [{ "id": "S1-L1", "text", "fact_ids": ["F22"] }],
//     "scenes": [{ "line_id": "S1-L1", "starts_at": "first words", "visual", "on_screen_text": [], "from": "C1-S3", ... }] }] }
// "from" takes a film scene whole (its picture, page, map, 3D set...); anything the Short's scene says itself wins.
// "picture" names a picture of the Short's own, kept in the film's assets.json without being in any film shot (a page the
// film never shows); give it a "visual" ("document", "archive_photo"). "credit" puts a shorter credit of its own on the picture. A page
// the film marks for other words can be marked for these: "marks": [{ "box": [x0, y0, x1, y1], "say": "ten miles wide" }].

// One length that suits YouTube Shorts (up to 180 s), Reels and TikTok.
export const LENGTH = { min: 60, max: 90, limit: 180, title: 100, caption: 2200, hashtags: 5 };
const WPS = 2.45; // words a second, as the film's narrator speaks, pauses included
export const wordsOf = (s) => s.lines.reduce((n, l) => n + l.text.split(/\s+/).filter(Boolean).length, 0);
export const secondsOf = (s) => wordsOf(s) / WPS;

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
// Every number in a text, in figures ("$250,000", "1903") or words ("seventeen", "four hundred", "seventy-six").
export function numbersIn(text) {
  const out = new Set(), s = String(text).toLowerCase().replace(/(\d),(?=\d{3})/g, "$1");
  for (const m of s.matchAll(/\d+(?:\.\d+)?/g)) out.add(+m[0]);
  let n = null;
  const close = () => { if (n !== null) out.add(n); n = null; };
  for (const w of s.split(/[^a-z]+/)) {
    const one = ONES.indexOf(w), ten = TENS.indexOf(w);
    if (w && one >= 0) n = n !== null && n % 10 === 0 && n >= 20 && one > 0 && one < 10 ? n + one : (close(), one);
    else if (w && ten > 0) { close(); n = ten * 10; }
    else if (w === "hundred" && n !== null) n *= 100;
    else if (w === "thousand" && n !== null) n *= 1000;
    else if (w) close();
  }
  close();
  return out;
}

const flat = (s) => String(s).toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
// The quoted words in a line: 'in perpetuity'. An apostrophe inside a word does not open a quotation.
// Where a picture starts once its line is reworded: the same words if they are still there, else the words at the same place
// in the new wording, a sentence start for a sentence start. Without it the checker's rewrite of "Three days later" into
// "By November 6" dropped the picture planned on those words, and the one before it was held for 14 seconds (Dec 2026).
export function reanchor(was, now, at) {
  if (!at || flat(now).includes(flat(at))) return at;
  const words = (t) => [...String(t).matchAll(/\S+/g)].map((m) => ({ w: m[0], i: m.index })), old = words(was), neu = words(now), n = flat(at).split(" ").length;
  const k = old.findIndex((_, j) => flat(old.slice(j, j + n).map((x) => x.w).join(" ")).startsWith(flat(at)));
  if (k < 0 || !neu.length) return "";
  const opens = (list, j) => j === 0 || /[.!?]['"’”]?$/.test(list[j - 1].w), want = Math.round((k / Math.max(1, old.length)) * neu.length);
  const near = (ok) => neu.map((_, j) => j).filter(ok).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
  const j = (opens(old, k) ? near((j) => opens(neu, j) && j > 0) : undefined) ?? Math.min(want, neu.length - 1);
  return neu.slice(j, j + Math.min(4, Math.max(3, n))).map((x) => x.w).join(" ");
}

export const quotesIn = (text) => [...String(text).replace(/[‘’]/g, "'").matchAll(/(?:^|[\s(])'([^]*?[^\s])'(?=$|[\s.,;:!?)])/g)].map((m) => m[1].replace(/[.,!?]$/, ""));

// What is wrong with a set of Shorts: [{ id, level: "fail" | "warn", name, detail }]. `film` is { facts, scenes, lines }.
export function checkShorts(shorts, film) {
  const out = [], facts = Object.fromEntries(film.facts.map((f) => [f.id, f])), scenes = new Set(film.scenes.map((s) => s.id)), seen = new Set();
  const spoken = flat(film.lines.map((l) => l.text).join(" "));
  for (const s of shorts) {
    const add = (level, name, detail) => out.push({ id: s.id, level, name, detail });
    if (!/^S\d+$/.test(s.id)) add("fail", "Name", `"${s.id}": name Shorts S1, S2, S3`);
    if (seen.has(s.id)) add("fail", "Name", "used twice"); seen.add(s.id);
    const sec = secondsOf(s), ids = new Set(s.lines.map((l) => l.id));
    if (sec < LENGTH.min - 5 || sec > LENGTH.max + 5) add("warn", "Length", `about ${sec.toFixed(0)} s (${wordsOf(s)} words); aim for ${LENGTH.min} to ${LENGTH.max} s`);
    if (s.title.length > LENGTH.title) add("fail", "Title", `${s.title.length} characters, over ${LENGTH.title}`);
    if (/[<>]/.test(s.title)) add("fail", "Title", "YouTube refuses < and >");
    if ((s.caption ?? "").length > LENGTH.caption) add("fail", "Caption", `${s.caption.length} characters, over ${LENGTH.caption}`);
    if ((s.hashtags ?? []).length > LENGTH.hashtags) add("warn", "Hashtags", `${s.hashtags.length}; use up to ${LENGTH.hashtags}`);
    const first = s.lines[0]?.text.split(/[.?!]/)[0].split(/\s+/).length ?? 0;
    if (first > 16) add("warn", "Hook", `the first sentence is ${first} words; people decide in about two seconds`);
    for (const l of s.lines) {
      const unknown = (l.fact_ids ?? []).filter((f) => !facts[f]);
      if (unknown.length) add("fail", l.id, `cites ${unknown.join(", ")}, not in facts.json`);
      if (!(l.fact_ids ?? []).length) { add("warn", l.id, "cites no fact"); continue; }
      const cited = l.fact_ids.map((f) => facts[f]).filter(Boolean), ground = cited.map((f) => `${f.claim} ${f.evidence} ${f.when} ${f.note}`).join(" ");
      const known = numbersIn(ground), odd = [...numbersIn(l.text)].filter((n) => n > 2 && !known.has(n));
      if (odd.length) add("warn", l.id, `${odd.join(", ")} is in none of its facts (${l.fact_ids.join(", ")}): worked out, or wrong?`);
      for (const q of quotesIn(l.text)) if (!flat(ground).includes(flat(q)) && !spoken.includes(flat(q))) add("fail", l.id, `quotes '${q}', which neither its facts nor the film says`);
      const shaky = cited.filter((f) => f.confidence === "low" || (f.disputed && f.confidence !== "high")).map((f) => f.id);
      if (shaky.length && !/reported|said|says|account|disputed|according|claim|about/i.test(l.text)) add("warn", l.id, `${shaky.join(", ")} is disputed or weakly sourced: say whose account it is`);
    }
    for (const c of s.scenes) {
      if (!ids.has(c.line_id)) add("fail", "Scenes", `a scene names the line ${c.line_id}, which is not there`);
      if (c.from && !scenes.has(c.from)) add("fail", "Scenes", `takes ${c.from}, which is not in the film`);
      if (c.picture && film.assets && !film.assets[c.picture]?.images?.length) add("fail", "Scenes", `its picture ${c.picture} is not among the film's pictures`);
      if (!c.from && !c.visual) add("fail", "Scenes", `a scene on ${c.line_id} has neither "from" nor "visual"`);
      if (c.starts_at && ids.has(c.line_id) && !flat(s.lines.find((l) => l.id === c.line_id).text).includes(flat(c.starts_at))) add("warn", "Scenes", `"${c.starts_at}" is not in ${c.line_id}; it will start with the line`);
    }
    if (s.scenes.length && s.scenes[0].line_id !== s.lines[0]?.id) add("fail", "Scenes", "no picture on the first line");
    const pace = sec / Math.max(1, s.scenes.length);
    if (pace > 6.5) add("warn", "Pace", `a new picture every ${pace.toFixed(1)} s; a Short needs one every 3 to 5 s`);
  }
  // Two Shorts on one subject compete with each other.
  for (let i = 0; i < shorts.length; i++) for (let j = 0; j < i; j++) {
    const a = new Set(shorts[i].lines.flatMap((l) => l.fact_ids ?? [])), b = new Set(shorts[j].lines.flatMap((l) => l.fact_ids ?? [])), same = [...a].filter((x) => b.has(x)).length;
    if (same / Math.min(a.size, b.size) > 0.6) out.push({ id: shorts[i].id, level: "warn", name: "Subject", detail: `shares ${same} of its ${a.size} facts with ${shorts[j].id}: is it a different story?` });
  }
  return out;
}

// What is marked on a page a Short shows: its own marks, else the film's. One timed to words this Short does not say is
// marked early on instead. `heard(say, line)`: is it said?
export const pageMarks = (scene, asset, line, heard) => { const list = scene?.marks ?? asset.highlights; return list ? { highlights: list.map((h) => (Array.isArray(h) || heard(h.say, line) ? h : h.box)) } : {}; };

const TALL_VIEWS = { study: { wide: "over", far: "over" }, warship: { wide: "bow", broadside: "bow", horizon: "bow" } };
// A Short's scene as the assembler wants it: the film's scene with the Short's own words over it.
export function fullScene(s, c, n, film) {
  const base = c.from ? film.scenes.find((x) => x.id === c.from) ?? {} : {};
  const { chapter, line_id, starts_at, line_ids, ...rest } = base, own = Object.fromEntries(Object.entries(c).filter(([k, v]) => k !== "from" && v != null));
  // Upright, the study and the ships are small in their wide views; the close ones fill the frame.
  if (rest.scene3d || own.scene3d) {
    const set = own.scene3d?.set ?? rest.scene3d.set, near = TALL_VIEWS[set]?.[rest.scene3d?.view ?? "wide"];
    own.scene3d = { ...(rest.scene3d?.set === set ? { ...rest.scene3d, ...(near && (set !== "study" || rest.scene3d.people) && rest.scene3d.shot !== "page" ? { view: near } : {}) } : {}), ...own.scene3d };
  }
  return { ...rest, on_screen_text: [], ...(c.from && !own.on_screen_text ? { on_screen_text: base.on_screen_text ?? [] } : {}), ...own, id: `${s.id}-${n + 1}`, from: c.from, starts_at: c.starts_at ?? "" };
}
