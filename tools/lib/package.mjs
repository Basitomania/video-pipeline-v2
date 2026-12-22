// The words of an upload package (projects/<p>/upload.json): YouTube's limits, and the checks on titles and thumbnail
// text. Shared by the script agent, which writes the words, and tools/package.mjs, which builds the files from them.
// Limits: developers.google.com/youtube/v3/docs/videos (title 100, description 5,000, tags 500 characters in all).
export const LIMITS = { title: 100, titleShown: 70, description: 5000, tags: 500, thumbWords: 4, thumbLines: 3, hashtags: 5 };
export const LAYOUTS = ["person", "scene", "document"];

const wordsIn = (s) => String(s ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [], SMALL = new Set("a an and as at by for from had has he her his in is it its no not of on or she so that the their they this to was were who with".split(" "));

// What is wrong with a package's words: [{ level: "fail" | "warn", name, detail }]. An empty list is a clean package.
export function checkWords(p) {
  const out = [], add = (level, name, detail) => out.push({ level, name, detail });
  const titles = p.titles ?? [], thumbs = p.thumbnails ?? [];
  if (titles.length < 3) add("warn", "Titles", `${titles.length}; YouTube can test 3`);
  titles.forEach((t, i) => {
    const n = `Title ${i + 1}`;
    if (t.text.length > LIMITS.title) add("fail", n, `${t.text.length} characters, over ${LIMITS.title}`);
    else if (t.text.length > LIMITS.titleShown) add("warn", n, `${t.text.length} characters: the end is cut off on most screens (about ${LIMITS.titleShown} show)`);
    if (/[<>]/.test(t.text)) add("fail", n, "YouTube refuses < and >");
  });
  if (thumbs.length < 3) add("warn", "Thumbnails", `${thumbs.length}; YouTube can test 3`);
  thumbs.forEach((t, i) => {
    const n = `Thumbnail ${t.id}`, words = t.lines.join(" ").split(/\s+/).filter(Boolean).length;
    if (!LAYOUTS.includes(t.layout)) add("fail", n, `unknown layout ${t.layout}`);
    if (!t.lines.length || t.lines.length > LIMITS.thumbLines) add("fail", n, `${t.lines.length} lines of text; use 1 to ${LIMITS.thumbLines}`);
    if (words > LIMITS.thumbWords) add("warn", n, `${words} words: too many to read at a glance`);
    const said = t.lines.join(" ").toLowerCase();
    if (titles.some((x) => x.text.toLowerCase() === said)) add("warn", n, "repeats a title word for word; let the two complete each other");
    // A is tested with the first title, B with the second, C with the third.
    const pair = new Set(wordsIn(titles[i]?.text)), again = [...new Set(wordsIn(said).filter((w) => !SMALL.has(w) && pair.has(w)))];
    if (again.length) add("warn", n, `says “${again.join(", ")}”, which its title says too; use the words for something the title leaves out`);
    // A name is as long as it is; any other long word is read too slowly, and is often a term nobody knows.
    const names = new Set(wordsIn([...titles.map((x) => x.text), ...(p.tags ?? [])].join(" "))), long = wordsIn(said).filter((w) => w.length >= 10 && !names.has(w));
    if (long.length) add("warn", n, `“${long.join(", ")}” is slow to read at this size; use a plainer word`);
  });
  const tags = (p.tags ?? []).reduce((a, t) => a + t.length + (t.includes(" ") ? 2 : 0) + 1, 0);
  if (tags > LIMITS.tags) add("fail", "Tags", `${tags} characters, over ${LIMITS.tags}`);
  if ((p.hashtags ?? []).length > LIMITS.hashtags || (p.hashtags ?? []).some((h) => !/^#[\p{L}\p{N}_]+$/u.test(h))) add("warn", "Hashtags", `use up to ${LIMITS.hashtags}, like #Panama, without spaces`);
  return out;
}
