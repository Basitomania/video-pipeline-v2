// The test film: what the stand-in model answers at each stage of the script agent. Two short chapters that use every
// kind of shot once. Some answers are wrong on purpose (marked WRONG), the way a model can be, and run.mjs checks that
// the pipeline catches each one. Fields left out are filled in from the schema the agent sends (stand-ins.mjs).
export const TOPIC = "Test film: Panama Canal treaty of 1903";
export const MIX = "3d=20,footage=8,photos=24,maps=15,documents=15,data=13,quotes=5";
export const BLOG = "a claim only a blog makes";
// What the stand-in Internet Archive has when a test asks for it ($SELFTEST_FILM).
const reel = (identifier, title, year, more = {}) => ({ identifier, title, year, creator: "National Archives", collection: ["usgovfilms"], description: `${title}. Ships pass the Gatun locks, Panama Canal.`, length: 60, ...more });
export const REELS = [
  reel("opening", "Opening of the Panama Canal", 1914, { length: 600 }), reel("locks", "Panama Canal locks", 1912, { shotlist: "A steamer rises in the lock" }),
  reel("talkie", "Panama Canal with narration", 1912, { sound: "Sd" }), // WRONG: sound in 1912
  reel("upload", "Panama Canal, rare", 1940, { creator: "somebody", collection: ["opensource_movies"], licenseurl: "http://creativecommons.org/publicdomain/zero/1.0/" }), // WRONG: only the uploader says it is free
  reel("acted", "The battle of the canal", 1914), reel("vague", "Scenes", 1913)];
export const CITY = { lon: -79.53475, lat: 8.95246, radius: 900 }; // covered by tools/maps/osm/casco-viejo.json

const src = (id, title, kind = "government") => ({ id, title, kind, url: `https://example.org/${id}`, publisher: "Test publisher" });
const fact = (id, claim, source, extra = {}) => ({ id, claim, evidence: claim, source_ids: [source], confidence: "high", ...extra });
const line = (id, text, fact_ids = [], device = "claim") => ({ id, text, fact_ids, device });

const C1 = [
  line("C1-L1", "On 18 November 1903, two men signed a treaty in Washington.", ["F1"], "hook"),
  line("C1-L2", "One of them, John Hay, was the American President.", ["F1"]), // WRONG: the checker corrects it
  line("C1-L3", "The other signed for Panama, a country fifteen days old.", ["F1", "F2"]),
  line("C1-L4", "So who had given him that power?", [], "question"),
];
const C2 = [
  line("C2-L1", "Panama had declared its independence on 3 November 1903.", ["F2"]),
  line("C2-L2", "The treaty granted the use, occupation and control of a zone ten miles wide.", ["F3"]),
  line("C2-L3", "The United States would pay ten million dollars, and later 250,000 dollars a year.", ["F4"]),
  line("C2-L4", "According to his critics, the envoy acted without formal consent.", ["F5"], "counterpoint"),
  line("C2-L5", "The canal opened to ships in August 1914.", ["F6"]),
  line("C2-L6", "At the end of 1999, the canal passed to Panama.", ["F8"], "payoff"),
  line("C2-L7", "One word had made the deal last: perpetuity.", ["F3"], "close"),
];
export const MEND = "The canal changed hands at the end of 1999, as a record shows.";
export const HAY = "One of them, John Hay, was the American Secretary of State.";

const sheet = {
  sources: [src("S1", "Treaty text", "primary_document"), src("S2", "A blog", "other")],
  facts: [fact("F1", "John Hay and Philippe Bunau-Varilla signed the treaty in Washington on 18 November 1903", "S1"),
    fact("F2", "Panama declared independence on 3 November 1903", "S1"),
    fact("F3", "Panama grants to the United States in perpetuity the use, occupation and control of a zone ten miles wide", "S1"),
    fact("F4", "The United States pays $10,000,000 and later $250,000 a year", "S1"),
    fact("F5", "Critics said the envoy acted without formal consent", "S1", { disputed: true }),
    fact("F6", "The canal opened in August 1914", "S1"),
    fact("F7", BLOG, "S2")],
};
const gapSheet = { sources: [src("S1", "Handover record")], facts: [fact("F1", "The canal passed to Panama at the end of 1999", "S1")] };

const outline = {
  title_options: ["Test title"], thumbnail_text_options: ["TEST"], central_question: "Who gave him that power?", one_line_answer: "Nobody quite did.",
  opening: { scene: "Two men sign", fact_ids: ["F1"], why: "It is odd" }, cast: [{ name: "John Hay", who: "the American Secretary of State", lead: true }],
  chapters: [
    { id: "C1", title: "Two Signatures", purpose: "open", beats: ["signing"], fact_ids: ["F1", "F2"], words: 40, ends_with: "who?", gaps: [] },
    { id: "C2", title: "Twenty Miles Wide", /* WRONG: the on-screen check corrects it */ purpose: "close", beats: ["terms"], fact_ids: ["F3", "F4", "F5", "F6"], words: 80, ends_with: "", gaps: ["When did the canal change hands?"] },
  ],
  moments: [{ id: "M1", date: "1902", event: "Panama is part of Colombia", chapter: "C1", center: [-77, 8], span: 15, places: [], holds: [{ land: ["Panama"], side: "Colombia" }], fact_ids: ["F2"] }], // WRONG: one moment, and no sides
  plants: [{ what: "Panama", plant_chapter: "C1", payoff_chapter: "C2" }],
};

const scene = (id, line_id, starts_at, visual, extra = {}) => ({ id, line_id, starts_at, visual, description: "test", ...extra });
const scenes = {
  C1: [
    scene("C1-S1", "C1-L1", "On 18 November 1903", "archive_photo", { asset_needed: "The signing", asset_query: "treaty signing 1903" }),
    scene("C1-S2", "C1-L2", "One of them", "archive_photo", { on_screen_text: ["John Hay", "Secretary of State"], asset_needed: "John Hay", asset_query: "John Hay portrait 1903" }),
    scene("C1-S3", "C1-L3", "The other signed for", "map", { map: { center: [-75, 15], span: 50, label: "PANAMA, 1903", year: 1903,
      places: [{ name: "Washington", lon: -77.04, lat: 38.9 }, { name: "Colón", lon: -79.9, lat: 9.36 }], arrows: [{ from: "Washington", to: "Colón" }],
      regions: [{ name: "COLOMBIA", lon: -73, lat: 4 }],
      lines: [{ label: "Guessed border", style: "border", points: [{ lon: -78, lat: 8 }, { lon: -77, lat: 7 }], fact_ids: [] }], // WRONG: rests on no fact
      fills: [{ countries: ["Panama"], label: "PANAMA", color: "red", say: "signed for Panama", fact_ids: ["F2"] }],
      dive: { place: "Lima", span: 1, say: "" } } }), // WRONG: no such place on the map
    scene("C1-S4", "C1-L4", "Who gave this man", "title_card", { on_screen_text: ["Who gave him that power?"] }), // WRONG: not the line's words
  ],
  C2: [
    scene("C2-S1", "C2-L1", "Panama had declared", "city", { city: { ...CITY, label: "Panama City", date: "3 November 1903", place: "Panama declares independence", year: 1903 } }),
    scene("C2-S2", "C2-L2", "The treaty granted the", "document", { on_screen_text: ["Article II"], asset_needed: "'Treaty text', 1903", asset_query: "treaty text 1903", quote: "the use, occupation and control", key: { words: "for all time", say: "" }, /* WRONG: not the page's words */ source_ids: ["S1"] }),
    scene("C2-S3", "C2-L2", "a zone ten miles", "data_card", { on_screen_text: ["20 miles wide", "The Canal Zone"] }), // WRONG: the on-screen check corrects it to 10
    scene("C2-S4", "C2-L3", "The United States would", "timeline", { on_screen_text: ["1903: $10 million", "1913: $250,000 a year"] }),
    scene("C2-S5", "C2-L4", "According to his critics", "org_chart", { org: { title: "Who acted for whom", fact_ids: ["F5"],
      nodes: [{ id: "gov", label: "Panama's government" }, { id: "envoy", label: "The envoy", sub: "Signed in Washington", parent: "gov", link: "dashed", link_label: "no formal consent" }],
      highlights: [{ node: "envoy", say: "the envoy acted" }] } }),
    scene("C2-S6", "C2-L5", "The canal opened to", "archive_photo", { on_screen_text: ["August 1914"], asset_needed: "The canal opening", asset_query: "Panama Canal opening 1914" }),
    scene("C2-S7", "C2-L6", "At the end of", "map", { map: { center: [-80, 8.7], span: 8, label: "THE CANAL", places: [{ name: "Panama City", lon: -79.52, lat: 8.98 }, { name: "Colón", lon: -79.9, lat: 9.36 }], moment: { id: "M9", say: "At the end" } } }), // WRONG: there is no such moment
    scene("C2-S8", "C2-L7", "One word had made", "quote_card", { on_screen_text: ["'in perpetuity'", "Treaty, Article II"] }),
  ],
};

const board = {
  backdrops: [{ scene_id: "C2-S3", backdrop: "C1-S2" }, { scene_id: "C2-S8", backdrop: "C2-S2" }],
  footage: [{ scene_id: "C2-S6", query: "Panama Canal opening", years: [1913, 1915] }],
  reconstructions: [
    { scene_id: "C2-S4", set: "warship", view: "wide", ships: 2, date: "5 May 1780" }, // WRONG: steel gunboats in 1780
    { scene_id: "C1-S1", set: "study", view: "wide", people: true, shot: "wide", date: "18 November 1903", place: "Washington" }],
};

const thumb = (id, layout, lines, extra) => ({ id, layout, lines, accent: 0, side: "left", color: "red", pins: [], why: "test", fact_ids: ["F1"], ...extra });
const upload = {
  search: { phrase: "canal treaty", why: "test" },
  titles: ["Test title one", "Test title two", "Test title three"].map((text) => ({ text, why: "test", fact_ids: ["F1"] })),
  thumbnails: [thumb("A", "person", ["WHO SIGNED"], { person: "C1-S3", ground: "C1-S3" }), // WRONG: C1-S3 is a map, not a person
    thumb("B", "scene", ["TEN MILES"], { ground: "C2-S7", pins: ["Nowhere"] }), thumb("C", "document", ["FOREVER?"], { page: "C2-S2" })],
  description: { hook: "A test film.", body: ["It is made by npm test."] }, hashtags: ["#Test"], tags: ["test"], pinned_comment: "Did it pass?",
  extra_chapters: [{ line_id: "C2-L3", title: "The price" }, { line_id: "C2-L6", title: "The handover" }, { line_id: "C9-L9", title: "Nowhere" }],
};

// The same chapter planned again ($SELFTEST_REPLAN): a new picture first, so every number moves up, and one that starts on
// other words.
const replanned = () => [scene("C2-S1", "C2-L1", "Panama had declared", "title_card", { on_screen_text: ["Panama"] }), { ...scenes.C2[0], starts_at: "independence on 3 November" }, ...scenes.C2.slice(1)]
  .map((s, i) => ({ ...s, id: `C2-S${i + 1}`, ...(s.org ? { starts_at: "acted without formal consent" } : {}) }));

// With film to plan around: the opening twice (it is long enough), and one that does not exist.
const filmed = () => scenes.C2.map((s) => (s.id === "C2-S6" ? { ...s, visual: "archive_footage", film: "A1" } : s.id === "C2-S8" ? { ...s, visual: "archive_footage", film: "A7" } : s)); // WRONG: there is no A7

const between = (prompt, tag) => JSON.parse(prompt.match(new RegExp(`<${tag}>\\s*([\\s\\S]*?)\\s*</${tag}>`))[1]);
const swap = (lines, id, text) => lines.map(({ id: i, text: t, fact_ids, device }) => ({ id: i, text: i === id ? text : t, fact_ids, device }));

// [stage name, how to know the request, the answer]. The answer is an object (structured output) or text.
const STAGES = [
  ["shorts", (s) => s.includes("You write vertical Shorts"), () => ({ shorts: [{ title: "Two names on a treaty", why: "Who signed.", caption: "Who signed it.", hashtags: ["#Panama"], lines: [{ id: "L1", text: "Two men signed the treaty.", fact_ids: ["F1"] }, { id: "L2", text: "Panama was new then.", fact_ids: ["F2"] }], scenes: [], thumbnail: { lines: ["TWO NAMES"], accent: 0, picture: "C1-S1" } }] })],
  ["shorts-view", (s) => s.includes("scrolling Shorts"), () => ({ story: "A treaty.", gaps: [{ line_id: "S1-L1", question: "Who were the two men?", why: "The story is about them.", need: true }, { line_id: "S1-L2", question: "How old was Panama?", why: "Curious.", need: false }], hook_paid: true, ending_lands: true, ending: "It lands." })],
  ["shorts-story", (s) => s.includes("story editor for a history channel's Shorts"), (p) => ({ // answers Q1 in line 1, and rewrites line 2 for no question at all: WRONG
    lines: [...p.split("<facts>")[0].matchAll(/^(S\d+-L\d+) \[([^\]]*)\]: (.*)$/gm)].map(([, id, f, text], i) => ({ id, text: i ? "Panama had just broken away." : "John Hay and Philippe Bunau-Varilla signed the treaty.", fact_ids: f.split(" ").filter(Boolean), for: i ? "" : "Q1" })),
    closed: ["Who were the two men?"], left: [{ question: "Why then?", why: "No fact says." }] })],
  ["shorts-check", (s) => s.includes("You are a strict fact-checker"), () => ({ lines: [{ line_id: "S1-L1", ok: true, issue: "", rewrite: "" }], titles: [], thumbnails: [] })],
  ["research", (s) => s.includes("research producer for a documentary YouTube"), () => "## Sources\nS1\n\n## Facts\nF1\n\n## Cold open candidates\nThe signing.\n\n## Plant and payoff links\nNone.\n\n## Posts\nnone\n"],
  ["gaps", (s) => s.includes("You fill specific gaps"), () => "## Sources\nS1\n\n## Facts\nGAP-FACTS"],
  ["facts", (s) => s.includes("convert a research dossier"), (p) => (p.includes("GAP-FACTS") ? gapSheet : sheet)],
  ["outline", (s, p) => p.startsWith("Plan a "), () => outline],
  ["write", (s, p) => p.startsWith("Write the narration"), (p) => ({ lines: p.includes("chapter C1 of") ? C1 : C2 })],
  // The first report has no JSON block, so the agent has to ask for it in a second request.
  ["check", (s, p) => s.includes("You are the fact-checker") && p.startsWith("Check every line"), (p) => report(p, { "C1-L2": ["wrong", "Hay was not President", HAY], "C2-L3": ["supported", "The page stopped before the passage", "", false] }, !p.includes("chapter C1"))],
  // With $SELFTEST_STORY the film has holes: see story() in run.mjs.
  ["story-outline", (s, p) => p.startsWith("This is the plan for a video"), () => ({ questions: [{ question: "Who signed?", state: "covered", chapter: "C1", fact_ids: ["F1"], after: 0 }] })],
  ["story-view", (s) => s.includes("watching a documentary for the first time"), (p) => (!process.env.SELFTEST_STORY ? { question: "Who?", answer: "Nobody quite did.", answered: "yes", gaps: [], ending: "It is settled." }
    : { question: "Who?", answer: "", answered: "partly", ending: "Not yet.", gaps: p.includes(MEND) ? [{ kind: "motive", line: "C2-L4", what: "What did he gain?", why: "It is his reason." }]
      : [{ kind: "unexplained", line: "C1-L3", what: "Who is the other one?", why: "He signs." }, { kind: "unfinished", line: "C2-L5", what: "What came of the canal?", why: "It is set up." }, { kind: "order", line: "C2-L7", what: "What was the weather?", why: "None." }] })],
  ["story-sort", (s) => s.includes("decide what to do about each"), (p) => ({ gaps: p.includes(MEND) ? [{ gap: 1, state: "no_fact", weakens: true, line: "C2-L4", fix: "Find out." }]
    : [{ gap: 1, state: "have_fact", weakens: true, line: "C1-L3", fact_ids: ["F99"], fix: "Say who he is." }, // WRONG: there is no F99, so it has to be looked up
      { gap: 2, state: "have_fact", weakens: true, line: "C2-L5", fact_ids: ["F6"], fix: "Say it opened." }, { gap: 3, state: "on_purpose", weakens: false, line: "C2-L7" }, { gap: 9, state: "have_fact", weakens: true, line: "C2-L1", fact_ids: ["F2"] }] })], // WRONG: nobody asked a ninth question
  ["story-fix", (s, p) => p.startsWith("A first-time viewer of this film"), (p) => { const was = between(p, "chapter"); return { lines: p.includes("in chapter C1 ") ? [...was, line("C1-L5", "He was a king.", ["F1"])] // WRONG, and there are no right words for it: left out
    : [...swap(was, "C2-L5", "The canal opened in May 1914."), line("C2-L8", MEND, ["F9"])] }; }], // WRONG: May; the checker corrects it
  ["story-check", (s, p) => s.includes("You are the fact-checker") && p.includes("are new, or were changed"), (p) => report(p, { "C1-L5": ["unsupported", "No king", ""], "C2-L5": ["wrong", "It was August", "The canal opened in August 1914."] })],
  ["recheck", (s, p) => s.includes("You are the fact-checker") && p.includes("were rewritten after an earlier"), (p) => report(p, { "C1-L2": ["wrong", "Hay was not Vice President", HAY] })],
  ["lines", (s, p) => s.includes("You are the fact-checker") && p.includes("go into the film as they stand"), (p) => report(p, { "C2-L6": ["overstated", "Only the canal passed", "At the end of 1999, the canal itself passed to Panama."], "C2-L5": ["supported", "The text of the page was lost", "", false] })],
  ["polish-check", (s, p) => s.includes("You are the fact-checker") && p.startsWith("An editor"), (p) => report(p, { "C2-L4": ["overstated", "The hedge disappeared", ""] })],
  ["check-convert", (s) => s.includes("Convert a fact-check report"), (p) => ({ summary: "converted", lines: p.match(/Line IDs: (.*)/)[1].split(", ").map((id) => ({ line_id: id, verdict: id === "C1-L2" ? "wrong" : "supported", issue: id === "C1-L2" ? "Hay was not President" : "", fix: id === "C1-L2" ? HAY : "" })) })],
  ["revise", (s, p) => p.startsWith("The fact-checker reviewed"), (p) => ({ lines: swap(between(p, "chapter"), "C1-L2", "One of them, John Hay, was the American Vice President.") })], // WRONG again
  ["polish", (s, p) => p.startsWith("You are the script editor"), (p) => ({ lines: swap(between(p, "chapter"), "C2-L4", "The envoy acted without formal consent.") })], // WRONG: drops the hedge
  ["film", (s, p) => s.includes("archive producer") && p.startsWith("This is the finished script"), () => ({ subjects: !process.env.SELFTEST_FILM ? [] : [
    { subject: "The canal opening", line_ids: ["C2-L5", "C9-L9"], year: 1914, years: [1910, 1916], queries: ["Panama Canal opening"] }, // WRONG: there is no C9-L9
    { subject: "Nobody's line", line_ids: ["C9-L9"], year: null, years: [1910, 1916], queries: ["nothing"] }] })], // WRONG: no real line
  ["film-read", (s, p) => s.includes("archive producer") && p.startsWith("For each subject"), (p) => { const list = JSON.parse(p.match(/^\[\{"film".*\]$/m)[0]), read = (title, shows, quote, place = "", name = "") => ({ subject: "T1", film: list.find((x) => x.title === title)?.film ?? 99, shows, quote, place, name, what: title });
    return { films: [read("The battle of the canal", "staged", "The battle of the canal"), read("Scenes", "event", "the first ship through"), read("Opening of the Panama Canal", "event", "Opening of the Panama Canal"), read("Panama Canal locks", "event", "rises in the lock", "Gatun", "canal locks"), read("Canal at work, 1912", "period", "Canal at work")] }; }], // WRONG: "Scenes" has no such words, and the locks were filmed two years before the opening
  // The second time it is asked, the same plan comes back, unless $SELFTEST_AGAIN asks for a better one.
  ["scenes", (s, p) => p.startsWith("Plan the pictures"), (p) => ({ scenes: p.includes("words whose page is not on screen: “in perpetuity” in C2-L1, during C2-S1 (S1,") ? [scenes.C2[0], scene("C2-S9", "C2-L1", "It was signed away", "document", { on_screen_text: ["Treaty, 1903"], asset_needed: "'Treaty text', 1903", asset_query: "treaty text 1903", quote: "in perpetuity", fact_ids: ["F3"] }), ...scenes.C2.slice(1)] : process.env.SELFTEST_AGAIN && p.includes("<first_plan>") ? scenes.C2.map((s) => (["C2-S4", "C2-S8"].includes(s.id) ? { ...s, visual: "archive_photo", asset_needed: "The canal", asset_query: "canal" } : s)) : p.includes("chapter C1 ") ? scenes.C1 : process.env.SELFTEST_REPLAN ? replanned() : process.env.SELFTEST_FILM ? filmed() : scenes.C2 })],
  ["continuity", (s) => s.includes("You are the story editor"), () => ({ plants: [{ what: "Panama", status: "lands", plant_line: "C1-L3", payoff_line: "C2-L6" }] })],
  ["board", (s) => s.includes("choosing its special shots"), () => (process.env.SELFTEST_FILM ? { ...board, footage: [{ scene_id: "C2-S8", film: "A2" }, { scene_id: "C1-S2", film: "A2" }, { scene_id: "C2-S6", film: "A1" }] } : board)], // WRONG: the same reel twice, and a shot that plays film already
  // With $SELFTEST_TARGET a change that may be made; otherwise only ones that may not.
  ["target", (s) => s.includes("looking at the whole film's shot plan"), () => ({
    staged: process.env.SELFTEST_TARGET ? [{ scene_id: "C2-S5", set: "chamber", view: "wide", lines: ["No formal consent"], why: "A vote" }, { scene_id: "C2-S2", set: "chamber", view: "high", why: "The terms" }] // WRONG: the second is being read out
      : [{ scene_id: "C2-S2", set: "chamber", view: "wide", why: "The terms" }, { scene_id: "C1-S2", set: "study", view: "lamp", why: "Him" }], // WRONG: a page being read out, and a picture another shot uses
    ...(process.env.SELFTEST_SWAP ? { maps: [{ scene_id: "C2-S4", label: "The money", center: [-78, 25], span: 40, year: 1903, places: [{ name: "Washington", lon: -77, lat: 39 }, { name: "Nowhere", lon: 999, lat: 0 }], arrows: [{ from: "Washington", to: "Nowhere" }], regions: [], fact_ids: ["F4", "F99"], why: "Where it went" }, { scene_id: "C2-S8", center: [500, 0], span: 9, places: [], arrows: [], regions: [], why: "None" }], // WRONG: a place off the earth, and a map of nothing
      } : {}),
    photos: [{ scene_id: "C9-S9", asset_needed: "Nothing", asset_query: "nothing at all", why: "None" }], // WRONG: no such shot
    reasons: [{ kind: "documents", why: "One treaty carries the film." }],
    ideas: [{ scene_id: "C2-S6", title: "A lock filling with water", shows: "A ship rises between two gates.", why: "How it works.", known: "It opened in 1914.", guessed: "The ship.", fact_ids: ["F6", "F99"], reuse: "Suez" }, // WRONG: there is no F99
      { scene_id: "C9-S9", title: "Nowhere", shows: "Nothing." }] })], // WRONG: no such shot
  ["onscreen", (s) => s.includes("only what is written and drawn on screen"), (p) => ({ items: between(p, "items").map(({ item, text, facts }) => text === "Twenty Miles Wide" ? { item, verdict: "wrong", fact_ids: ["F3"], issue: "The treaty says ten miles", fix: "Ten Miles Wide" } : text === "20 miles wide"
    ? { item, verdict: "wrong", fact_ids: ["F3"], issue: "The treaty says ten miles", fix: "10 miles wide" } : { item, verdict: "supported", fact_ids: facts.length ? facts : ["F1", "F99"] }) })], // WRONG: there is no F99
  ["package", (s) => s.includes("You write the packaging"), () => upload],
  ["ideas", (s) => s.includes("commissioning editor"), () => ({ text: "Notes on three ideas.", found: ["https://news.example.org/now", "https://www.example.org/then/"] })],
  ["ideas-grade", (s) => s.includes("skeptical second editor"), (p) => (p.includes("no news behind it now") ? { verdict: "Nothing current connects.", ideas: [idea("Quiet history", "none")] }
    : { verdict: "The first is the strongest.", ideas: [idea("Only alike", "parallel"), idea("Claimed cause", "cause", { proof: ["search result 4"] }), idea("Invented source", "direct", { proof: ["https://made-up.example.org/x"] }), idea("Real link", "direct", { proof: ["example.org/then"], rivals: ["long1", "nowhere"] })] })], // WRONG: two claim a link no source makes, and one leaves https:// out
  ["editor-look", (s, p) => s.includes("senior video editor") && p.startsWith("Below is the whole film"), (p) => { const ids = [...p.matchAll(/^\{"shot":"([^"]+)"/gm)].map((m) => m[1]), say = (shot, weight, text) => (ids.includes(shot) ? [{ shot, frame: 2, kind: "match", weight, text, fix: "Show the other man." }] : []);
    return { shots: ids.map((id) => ({ id, shows: "A picture", fits: "yes" })), findings: [...say("C1-S2", "should", "One man is seen where two are named."), ...say("C2-S8", "should", "The film is scratched."), { shot: "C9-S9", frame: 1, kind: "match", weight: "should", text: "Nowhere", fix: "" }] }; }], // WRONG: old film is scratched, and there is no such shot
  ["editor-cut", (s, p) => s.includes("senior video editor") && p.startsWith("You have looked at every shot"), (p) => ({ verdict: "Nearly ready.", opening: "It holds.", ending: "It lands.",
    list: [...p.matchAll(/^(\d+)\. (C\d+-S\d+)/gm)].map(([, n, id]) => ({ n: Number(n), keep: id !== "C2-S8", weight: "should", why: "Seen" })), more: /^1\. C1-S2/m.test(p) && !/white half/.test(p) ? [{ shot: "C2-S3", kind: "pace", weight: "could", text: "Three maps in a row.", fix: "Use a photo." }] : [] })],
  ["news", (s) => s.includes("news desk of a documentary"), () => ({ text: "Notes on the present.", found: ["https://news.example.org/now"] })],
  ["news-sort", (s) => s.includes("news desk's notes"), () => ({ summary: "One thing moved.", items: [news("C1-L1", "changed", "The office has changed hands.", "Somebody new holds the office today."), news("C1-L2", "holds", "Still so.", "", []), news("C9-L9", "holds", "Nowhere.", "")] })], // WRONG: no source, and a line that is not there
];
const found = (url, title = "A source") => ({ title, publisher: "Example", url, date: "" }), month = () => new Date().toISOString().slice(0, 7);
const idea = (title, kind, { proof = ["https://example.org/then"], rivals = [] } = {}) => ({ title, topic: `${title}: a test topic`, angle: "From today to then and back.", why: "Because.", current: kind === "none" ? { what: "", date: "", sources: [] } : { what: "Something happens now.", date: month(), sources: [found("https://news.example.org/now")] },
  history: { what: "Something happened then.", when: "1903", sources: [found("https://example.org/then")] }, link: { kind, why: "They are joined.", quote: "words that join them", sources: proof.map((u) => found(u)) }, stays: { for: "months", why: "It is slow." }, make: { sources: "A treaty", pictures: "Photos", maps: "A map" }, risks: [], minutes: 12, rivals });
const news = (id, status, now, rewrite, sources = [found("https://news.example.org/now")]) => ({ id, says: "today", status, now, sources, rewrite });
function report(prompt, flags, block = true) {
  const lines = between(prompt, "lines").map(({ line_id }) => ({ line_id, verdict: flags[line_id]?.[0] ?? "supported", issue: flags[line_id]?.[1] ?? "", fix: flags[line_id]?.[2] ?? "", verified_at_source: flags[line_id]?.[3] ?? true }));
  return block ? `Report.\n\n\`\`\`json\n${JSON.stringify({ lines, summary: "ok" })}\n\`\`\`` : "Report, with the JSON block forgotten.";
}

export function answer(system, prompt) {
  const hit = STAGES.find(([, is]) => is(system, prompt));
  if (!hit) throw new Error(`the stand-in model does not know this request: "${prompt.slice(0, 80)}". A new stage needs an answer in tests/film.mjs`);
  return { stage: hit[0], reply: hit[2](prompt) };
}
