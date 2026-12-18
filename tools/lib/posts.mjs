// Real social media posts: which addresses are posts, and what the platform itself says about one. Shared by
// tools/assets/social.mjs (captures them) and the script agent (plans them). A post is never recreated or trusted
// from memory: lookup() asks the platform's public embed service, so a wrong address, author or quote is caught
// before it reaches a scene. Only the post's address is sent.
export const UA = "video-pipeline-social-capture/1.0 (documentary research)";

const POST = [
  { name: "X", test: /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([^/]+)\/status\/(\d+)/, oembed: (u) => `https://publish.twitter.com/oembed?url=${encodeURIComponent(u)}&omit_script=1&dnt=true&theme=light`, script: "https://platform.twitter.com/widgets.js" },
  { name: "Bluesky", test: /^https?:\/\/bsky\.app\/profile\/([^/]+)\/post\/(\w+)/, oembed: (u) => `https://embed.bsky.app/oembed?url=${encodeURIComponent(u)}`, script: "https://embed.bsky.app/static/embed.js" },
  { name: "Truth Social", test: /^https?:\/\/(?:www\.)?truthsocial\.com\/@?([^/]+)\/(?:posts\/)?(\d+)/, refuse: "Truth Social blocks automated requests" },
  { name: "Mastodon", test: /^https?:\/\/[^/]+\/@([^/]+)\/(\d+)/, oembed: (u) => `https://${new URL(u).host}/api/oembed?url=${encodeURIComponent(u)}`, script: null },
];
export const platformOf = (url) => POST.find((p) => p.test.test(url ?? "")) ?? null;

const plain = (html) => String(html ?? "").replace(/<br\s*\/?>|<\/p>/gi, " ").replace(/<[^>]+>/g, "")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&(amp|lt|gt|quot|apos|nbsp|mdash);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—" }[e])).replace(/\s+/g, " ").trim();
export const wordsOf = (s) => plain(s).toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/https?:\S+/g, " ").match(/[\p{L}\p{N}]+/gu) ?? [];

// Are these words in that text, in order and together? (accents, case and punctuation aside)
export function says(text, quote) {
  const t = wordsOf(text), q = wordsOf(quote);
  return q.length > 0 && t.some((_, i) => q.every((w, j) => t[i + j] === w));
}

// What the platform says about a post: { platform, handle, author, authorUrl, date, text, html }. Throws if it cannot be shown.
export async function lookup(url) {
  const p = platformOf(url);
  if (!p) throw new Error("not a supported post address");
  if (p.refuse) throw new Error(p.refuse);
  const r = await fetch(p.oembed(url), { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${p.name} embed answered ${r.status} (deleted, private or not public?)`);
  const o = await r.json();
  // The post's own words are the first paragraph of the embed; the name and date follow it.
  return { platform: p.name, script: p.script, handle: url.match(p.test)[1], author: o.author_name ?? "", authorUrl: o.author_url ?? "", html: o.html,
    text: plain(o.html.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? ""), date: (o.html.match(/<a[^>]*>([A-Z][a-z]+ \d{1,2}, \d{4})<\/a>\s*<\/blockquote>/) ?? [])[1] ?? "" };
}

const pictureOnly = (text) => !wordsOf(String(text).replace(/\b(pic\.(twitter|x)\.com|t\.co)\/\S+/g, " ")).length;
const samePerson = (noted, real) => { const r = new Set(wordsOf(`${real.author} ${real.handle}`)), j = [...r].join(""); return wordsOf(noted).some((w) => w.length > 3 && (r.has(w) || j.includes(w))); };

// The posts a script may use, from the ones the researcher noted. Each is confirmed by its platform: it exists, it is by the
// person noted, and it says the words noted; the platform's text, author and date replace the notes. Statements are often
// posted as a picture, which the platform cannot read out: those (and Truth Social, which answers no lookups) are marked
// check: "picture", and social.mjs uses them only if the words are found in the captured image. `drop` hears why one is
// left out.
export const inPicture = (text) => pictureOnly(text);
export async function confirmPosts(list, factById, drop = () => {}) {
  const out = [];
  for (const p of list ?? []) {
    const at = platformOf(p.url), facts = (p.fact_ids ?? []).filter((id) => factById[id]);
    const no = (why) => drop(p, why);
    if (!at) { no("not the address of a single post on X, Bluesky or Mastodon"); continue; }
    if (out.some((o) => o.url === p.url)) { no("listed twice"); continue; }
    if (!facts.length) { no("no fact in the fact sheet rests on it"); continue; }
    if (at.refuse) { out.push({ id: p.id, url: p.url, platform: at.name, author: p.author, date: p.date, text: p.text, fact_ids: facts, check: "picture", by_hand: true }); continue; }
    try {
      const real = await lookup(p.url);
      if (!samePerson(p.author, real)) { no(`it is by ${real.author}, not ${p.author}`); continue; }
      if (pictureOnly(real.text)) { out.push({ id: p.id, url: p.url, platform: real.platform, author: real.author, handle: real.handle, date: real.date || p.date, text: p.text, fact_ids: facts, check: "picture" }); continue; }
      if (!says(real.text, p.text)) { no(`it does not say "${String(p.text).slice(0, 60)}"; it says "${real.text.slice(0, 80)}"`); continue; }
      out.push({ id: p.id, url: p.url, platform: real.platform, author: real.author, handle: real.handle, date: real.date || p.date, text: real.text, fact_ids: facts });
    } catch (e) { no(e.message); }
  }
  return out;
}

// A scene that shows a post becomes a quote card with the post's address: social.mjs swaps in the real post once it is
// approved and captured, and until then (or if the post is deleted) the card carries the same words.
export function postScene(sc, posts, line, used) {
  const want = sc.post, p = posts.find((x) => x.id === want?.post_id);
  const why = !p ? `unknown post ${want?.post_id ?? ""}` : used.has(p.id) ? `${p.id} is already shown in this chapter`
    : !says(p.text, want.highlight) ? `"${want.highlight}" is not in the post` : !says(line.text, want.say) ? `"${want.say}" is not spoken in ${line.id}` : "";
  const { post, ...rest } = sc;
  if (why) return { scene: { ...rest, visual: "quote_card" }, why };
  used.add(p.id);
  return { scene: { ...rest, visual: "quote_card", post_url: p.url, post_quote: want.highlight, post_say: want.say, ...(p.check ? { post_check: p.check } : {}) }, why: "" };
}
