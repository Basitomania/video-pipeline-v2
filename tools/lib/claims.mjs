// What can be seen wrong in a sentence without understanding it: a number, a date, a quotation or a name that its facts do not hold.
// Free, for the film's lines and the Shorts alike. It cannot see a wrong person who is also in the facts, a reversed meaning or an
// invented motive: that is the fact-checker's work (tools/script-agent/fact-check.mjs).
//
// Tried on the 115 lines of the evals (Dec 2026): dates and quotations never complained about a right line. Two rules were left out,
// because they were no better than a coin: any disputed fact told without a hedge (12 of 48 wrong lines, 13 of 67 right ones), and a
// name that the sheet knows but the cited facts do not (9 and 12).
const flat = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’‘']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const words = (f) => `${f.claim} ${f.evidence} ${f.when}`;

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

// The quoted words in a line: 'in perpetuity', "in perpetuity". An apostrophe inside a word does not open a quotation.
export const quotesIn = (text) => { const t = String(text).replace(/[‘’]/g, "'").replace(/[“”]/g, '"'); return [...[...t.matchAll(/(?:^|[\s(])'([^]*?[^\s])'(?=$|[\s.,;:!?)])/g)], ...[...t.matchAll(/"([^"]*[^\s"])"/g)]].map((m) => m[1].replace(/[.,!?]$/, "")); };

const MONTHS = "January February March April May June July August September October November December".split(" ");
const NAME = "(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)", month = (m) => MONTHS.findIndex((x) => x.startsWith(m.slice(0, 3)));
// { months: {10}, days: {"10-18"} }: as "November 18", "18 November", "Nov. 3 to 6" or "1903-11-18".
export function datesIn(text) {
  const t = String(text ?? ""), months = new Set(), days = new Set(), day = (m, d) => days.add(`${m}-${+d}`);
  for (const [, m] of t.matchAll(new RegExp(`\\b${NAME}\\b`, "g"))) months.add(month(m));
  for (const [, m, d] of t.matchAll(/\b\d{4}-(\d\d)(?:-(\d\d))?\b/g)) { months.add(+m - 1); if (d) day(+m - 1, d); }
  for (const [, m, a, b] of t.matchAll(new RegExp(`\\b${NAME}\\.? (\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:(?: ?[-–] ?| and | or | to )(\\d{1,2})(?![\\d,]))?`, "g"))) { day(month(m), a); if (b) day(month(m), b); }
  for (const [, d, m] of t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?${NAME}\\b`, "g"))) day(month(m), d);
  return { months, days };
}
// Words written as names, but for the first of a sentence and of a quotation, which have a capital anyway.
export const namesIn = (text) => [...new Set(String(text).split(/(?<=[.?!:]['"’”]?)\s+/).flatMap((s) => s.split(/\s+/).slice(1).filter((w) => !/^['"‘“(]/.test(w)).map((w) => w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "").replace(/['’]s$/, "")).filter((w) => /^\p{Lu}\p{Ll}{2}/u.test(w) && !MONTHS.includes(w))))];

const HEDGE = /\b(report(ed|s|edly)?|said|says?|accounts?|disput\w+|according|claim\w*|about|around|perhaps|probabl[ey]|may|might|historians?|argu\w+|disagree\w*|believ\w+|estimat\w+|nearly|almost|likely|appears?|seem(s|ed)|unclear|suggest\w*|alleg\w+|insist\w*|told|wrote|recalled|remember\w*|differ\w*|versions?|critics?)\b/i;
const list = (l) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : l[0]);

// [{ path, item, text }] for one sentence. facts: the whole sheet; sources: so that an author may be named; also: other words that
// may be quoted (a Short may quote the film). Each can be mistaken, so each can be answered with "This is right".
export function doubts(line, facts, { sources = [], also = "" } = {}) {
  const cited = (line.fact_ids ?? []).map((id) => facts.find((f) => f.id === id)).filter(Boolean), out = [], add = (path, item, text) => out.push({ path, item, text }); if (!cited.length) return out;
  const proof = cited.map(words).join(" "), notes = cited.map((f) => f.note).join(" "), sure = numbersIn(proof), all = numbersIn(`${proof} ${notes}`), said = [...numbersIn(line.text)].filter((n) => n > 2);
  const odd = said.filter((n) => !all.has(n)), noted = said.filter((n) => all.has(n) && !sure.has(n));
  if (odd.length) add("numbers", odd.join(", "), `${odd.join(", ")} ${odd.length > 1 ? "are" : "is"} in none of its facts. Worked out, or wrong?`);
  if (noted.length) add("note", noted.join(", "), `${noted.join(", ")} ${noted.length > 1 ? "are" : "is"} only in the researcher’s remark on the fact, not in the source’s words`);
  const ground = datesIn(`${proof} ${notes}`), when = datesIn(line.text), months = [...when.months].filter((m) => !ground.months.has(m)), days = [...when.days].filter((d) => !ground.days.has(d) && !months.includes(+d.split("-")[0]));
  const dates = [...months.map((m) => MONTHS[m]), ...days.map((d) => { const [m, n] = d.split("-"); return `${MONTHS[m]} ${n}`; })]; if (dates.length) add("dates", dates.join(", "), `${list(dates)} ${dates.length > 1 ? "are" : "is"} in none of its facts. Another date there?`);
  const may = flat(`${proof} ${notes} ${also}`); for (const q of quotesIn(line.text)) if (!may.includes(flat(q))) add(`quote:${q}`, `‘${q}’`, `‘${q}’ is not word for word in its facts`);
  // French is known by Frenchman, and America by American.
  const known = [...new Set(flat([...facts.map((f) => `${words(f)} ${f.note}`), ...sources.map((s) => `${s.title} ${s.publisher}`), also].join(" ")).split(" "))], has = (w) => known.some((k) => k === w || (w.length > 4 && k.startsWith(w.slice(0, 5))));
  const names = namesIn(line.text).filter((n) => !flat(n).split(" ").every(has)); if (names.length) add("names", names.join(", "), `${list(names)} ${names.length > 1 ? "are" : "is"} nowhere in the fact sheet`);
  const shaky = cited.filter((f) => f.confidence === "low" || (f.disputed && f.confidence !== "high")).map((f) => f.id);
  if (shaky.length && !HEDGE.test(line.text)) add("hedge", shaky.join(", "), `${list(shaky)} ${shaky.length > 1 ? "are" : "is"} disputed or weakly sourced, and the line tells it as settled. Say whose account it is`);
  return out;
}
