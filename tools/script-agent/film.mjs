// Real film, looked for before the shots are planned: what a camera could have seen of this story, what the archives have of
// it, and what each reel really shows. Two requests with a free search between them; the rules are in
// tools/lib/archive-film.mjs, which has the last word. Nothing is downloaded here.
import { FIRST_FILM, WAITS, askAgain, fromLists, near, net, searchFilm, settleFilm, sources, unfit, words } from "../lib/archive-film.mjs";
import { lateRule, recentLines, since } from "../lib/recent.mjs";

const system = "You are the archive producer of a narrated history channel whose name rests on showing the real thing. You know what cameras filmed and when, how archives catalogue it, and how often early 'news' film was acted out for the camera.";

// `once(name, make)` keeps what a step made, `put(name, value)` writes it anew. `again`: ask only the searches that got no
// answer the last time, and have Claude read only what they bring; `was` is the film there is.
const LATE = 6;
export async function findFilm({ topic, lines, facts, want, once = (_, make) => make(), put = () => {}, again = false, was = [] }) {
  const [{ call }, { FilmSubjects, FilmRead }] = await Promise.all([import("./lib.mjs"), import("./schemas.mjs")]);
  const where = sources(), europe = where.includes("Europeana"), late = recentLines(lines, facts), most = Math.min(12, Math.max(4, want * 2)) + (late.length ? 2 : 0), known = new Set(lines.map((l) => l.id));
  const asked = await once("subjects", async () => (await call({
    stage: "film", effort: "medium", schema: FilmSubjects, system,
    prompt: `This is the finished script of a film about: ${topic}

Name up to ${most} subjects in it that a camera plausibly filmed, from ${FIRST_FILM} on, best first. We look them up in the Internet Archive (US National Archives, Library of Congress films, Prelinger, newsreels)${europe ? ", Wikimedia Commons and Europeana (the archives of Europe)" : " and Wikimedia Commons"}.
- First the events themselves: an arrival, a ceremony, a ship, troops, a crowd, a building site, a speech. Then the places, machines and people of the story as they looked within a few years of it.
${lateRule(late)}- A subject must be something the narration talks about, in line_ids. Never a private talk, a document, a letter, or anything nobody would have filmed.
- year: the year of the event the lines tell, or null when they are about a place or thing and not one event.
- years: [from, to], the years in which film of this would still be honest to show here: for an event its own year and the years close to it, in which the place, the dress and the machines were the same. At most about 15 years in all.
- queries: 1 to 3 searches of 2 to 4 words each, as a catalogue would name it (the place and the thing, or the person and the place), the most exact first. Every word of a search has to match, so leave out dates and words like "film".${europe ? `
  European archives describe their film in their own language. For a subject in Europe, or one a European country filmed (its empire, its wars, its ships), add one search in that country's language, named as its archives would (Dutch, French, German, Italian and so on).` : ""}
Fewer is better than far-fetched, and none is fine.

<script>
${lines.map((l) => `${l.id}: ${l.text}`).join("\n")}
</script>

<facts>
${JSON.stringify(facts.map(({ id, claim, when }) => ({ id, claim, when })))}
</facts>`,
  })).parsed.subjects);
  const now = new Date().getFullYear();
  const subjects = asked.map((s) => ({ ...s, line_ids: s.line_ids.filter((id) => known.has(id)), queries: s.queries.map((q) => q.trim()).filter((q) => words(q).length).slice(0, europe ? 4 : 3), years: s.years.length === 2 ? [Math.max(FIRST_FILM, Math.min(...s.years)), Math.min(now, Math.max(...s.years))] : null }))
    .filter((s) => s.line_ids.length && s.queries.length && s.years && s.years[0] <= s.years[1]).slice(0, most).map((s, i) => ({ ...s, id: `T${i + 1}`, query: s.queries[0] }));
  if (!subjects.length) return { films: [], left_out: [], none: [], subjects: [], sources: where };

  if (late.length && !subjects.some((s) => s.years[1] >= since())) console.warn(`  ${late.length} line${late.length === 1 ? " tells" : "s tell"} of the last years, and no film of them was asked for`);
  const best = (s, list) => list.filter((c) => near(c, s.queries)).sort((a, b) => b.score - a.score);
  const tell = (s, list, more = "") => console.log(`  ${s.subject} (${s.years.join("-")}): ${list.length}${more} found, ${list.filter((c) => !unfit(c, s.years)).length} with rights and a date that hold`);
  const asker = (by) => { const of = Object.fromEntries(subjects.map((s) => [s.id, s])); return (w, list) => { for (const c of list) by[w.subject].set(c.url, by[w.subject].get(c.url) ?? c); }; };
  let fresh = false, found = await once("found", async () => {
    fresh = true; const by = Object.fromEntries(subjects.map((s) => [s.id, new Map()])), take = asker(by), shut = {}, busy = []; Object.assign(net, { lost: 0, busy: 0, after: 0 });
    for (const s of subjects) for (const q of s.queries) take({ subject: s.id }, await searchFilm(q, s.years, { shut, busy: (w) => busy.push({ subject: s.id, years: s.years, ...w }) }));
    const refused = net.lost - net.busy, { listed, left: waiting } = await fromLists(await askAgain(busy, take), take), out = {};
    for (const s of subjects) { out[s.id] = best(s, [...by[s.id].values()]).slice(0, 12); tell(s, out[s.id]); }
    return { by: out, waiting, listed, lost: refused };
  });
  // Kept before the searches were listed one by one: which of them got no answer is not known, so Commons is asked them all.
  found.waiting ??= found.lost ? subjects.flatMap((s) => s.queries.map((query) => ({ subject: s.id, years: s.years, query, source: "Wikimedia Commons" }))) : [];
  found.listed ??= [];
  if (again && !fresh && found.waiting.length + found.listed.length) {
    const by = Object.fromEntries(subjects.map((s) => [s.id, new Map()])); Object.assign(net, { lost: 0, busy: 0, after: 0 });
    const take = asker(by), left = await askAgain([...found.waiting, ...found.listed], take, [0, ...WAITS.slice(0, 3)]), more = await fromLists(left.filter((w) => !found.listed.includes(w)), take), waiting = more.left, listed = [...left.filter((w) => found.listed.includes(w)), ...more.listed]; // a list is read once
    // New finds go after the old ones: a film is known to the reader by its place in this list.
    for (const s of subjects) { const had = found.by[s.id] ??= [], more = best(s, [...by[s.id].values()].filter((c) => !had.some((h) => h.url === c.url))).slice(0, LATE).map((c) => ({ ...c, late: true })); had.push(...more); if (more.length) tell(s, more, " more"); }
    found = { ...found, waiting, listed, lost: 0 }; put("found", found);
  }
  const open = found.waiting.length + found.lost, count = (id) => found.waiting.filter((w) => w.subject === id).length;
  if (open) console.warn(`  ${open} search${open > 1 ? "es" : ""} got no answer from the archives, so there may be more film than this`);
  const all = subjects.map((s) => ({ ...s, found: found.by[s.id] ?? [], waiting: count(s.id), listed: found.listed.filter((w) => w.subject === s.id).length }));
  const looks = (from) => all.map((s) => ({ ...s, look: s.found.map((c, i) => ({ c, i })).filter(({ c, i }) => i >= from(s) && !unfit(c, s.years)) })).filter((s) => s.look.length);
  const ask = async (fit) => (await call({
    stage: "film-read", effort: "medium", schema: FilmRead, system,
    prompt: `For each subject below the archives gave these films. From the catalogue's own words, say what each one shows. You cannot see the film: what the record does not say, you do not know.

For each film, best first within its subject:
- shows: "event" only if the record says this is that very event, filmed at the time. "period" if it shows the same place, people or kind of thing in those years, but not that event. "staged" if it was or may have been acted: a fiction film, a re-enactment (battles of 1898 to 1905 were often acted in a studio or with models), a later documentary that only tells of it. "other" if it shows something else, or the record is too vague to tell.
- quote: the words of the record that prove it, 2 to 12 consecutive words, copied exactly, in its own language, from its title, description or shot list, or from the archive's list it stands in (filed_under). Leave it empty if there are none.
- place: the name of the place where it was filmed, in up to 4 words of the record ("Gatun", "Culebra Cut"); else empty.
- name: what is in the picture, for the label on screen that tells viewers what they are really looking at: 1 to 5 words that all stand in the record, without place or year ("canal locks", "street traffic"); else empty.
- what: in English, one plain sentence on what is in the picture, and, when it is a long reel, which part of it we want.
Beware of a date in the record that cannot be right (a ship, a building or a lock that did not exist yet): then say "other", and why in what. A film about the past made later is not film of the past.

${fit.map((s) => `<subject id="${s.id}" wanted="${s.subject.replace(/"/g, "'")}" event_year="${s.year ?? "none"}" years="${s.years.join("-")}">
${s.line_ids.map((id) => lines.find((l) => l.id === id).text).join(" ")}
${JSON.stringify(s.look.map(({ c, i }) => ({ film: i, title: c.title, year: c.year, minutes: c.seconds ? +(c.seconds / 60).toFixed(1) : null, by: c.creator ?? c.artist ?? "", description: c.description, shot_list: c.shotlist ?? "", ...(c.filed ? { filed_under: c.filed } : {}) })))}
</subject>`).join("\n\n")}`,
  })).parsed.films;
  // Read once; after a second search only what came after.
  const first = looks(() => 0); let made = false, read = first.length ? await once("read", () => { made = true; return ask(first); }) : [];
  const later = made ? [] : looks((s) => found.shown?.[s.id] ?? (s.found.some((c) => c.late) ? s.found.findIndex((c) => c.late) : s.found.length));
  if (later.length) { read = [...read, ...await ask(later)]; put("read", read); }
  if (made || later.length) put("found", { ...found, shown: Object.fromEntries(all.map((s) => [s.id, s.found.length])) });
  // What never got as far as being read is left out for what is wrong with it.
  const told = settleFilm(all, read, was), seen = new Set([...told.films.map((f) => f.film.url), ...told.left_out.map((x) => x.page)]);
  const early = all.flatMap((s) => s.found.filter((c) => unfit(c, s.years) && !seen.has(c.url) && !seen.has(c.page)).slice(0, 3).map((c) => ({ subject: s.subject, title: c.title, year: c.year, page: c.page, why: unfit(c, s.years) })));
  return { ...told, left_out: [...told.left_out, ...early], subjects: all.map(({ id, subject, year, years, line_ids, queries, waiting, found: f }) => ({ id, subject, year, years, line_ids, queries, found: f.length, ...(waiting ? { waiting } : {}) })), sources: where, ...(open ? { lost: open } : {}), ...(found.waiting.length ? { waiting: found.waiting.map(({ subject, query, source }) => ({ subject, query, source })) } : {}), ...(found.listed.length ? { listed: found.listed.map(({ subject, query, source }) => ({ subject, query, source })) } : {}) };
}

// The found film as a planner sees it.
export const filmList = (films) => JSON.stringify(films.map((f) => ({ film: f.id, kind: f.kind, year: f.year, place: f.place || undefined, shows: f.what, catalogue: f.quote, about: f.subject, lines: f.line_ids, shots: f.shots > 1 ? `up to ${f.shots}, each another part of it` : 1 })));
