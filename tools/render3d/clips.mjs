// Which Blender clip a 3D shot should play, and whether it is still right for it. Shared by render.mjs (what to
// render) and tools/assemble/plan.mjs (what to play).
//
// A clip's fingerprint covers what Blender draws: the set and its options, the real page on the desk (by content)
// and the set's scripts. The stamp, figure and lines are drawn over the clip by Remotion, so rewording them keeps it.
// Its length may be a little longer than the shot (the camera move just ends a moment later), never shorter.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { planFor } from "../maps/city.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
// 24 samples match 64 on every set (SSIM 0.998 or better, measured 2026-12-18) in about half the time.
export const QUALITY = { final: { samples: 24, percent: 100, dir: "render3d" }, draft: { samples: 8, percent: 50, dir: "render3d/draft" } };
export const TAIL = 0.3; // seconds rendered past the shot's end, for the dissolve

// The sets there are, for everything that has to know them: the script agent (what it may stage, and when), the
// visual mix and the checks. `years` is when a set looks right; `views` are its cameras (the VIEWS of its script);
// `options` are the other spec fields it understands, with the allowed values (the first is the default); `varies` means
// "variant" gives another place of the same kind; `states` that the same view in another "state" is another picture; `needs` says when a view makes sense; `only` that the set was built for one story, so it is not counted as a picture any film could use; `from` the real photos, film or records it was rebuilt from: a set without them is not offered to a new film (tools/lib/real3d.mjs). A new set is a script here, an
// entry in this list, and nothing else; one that is yours alone goes in a folder of its own (ownSets below).
const CROWD = ["few", "none", "crowd", "troops"], TIME = ["day", "night"];
// A view that would hide the people a scene is about, or stand inside them, is not offered to it.
const fewPeople = (x) => !["crowd", "troops"].includes(x.crowd);
export const SETS = {
  study: { what: "a desk by lamplight in a book-lined room with a fire, at night. With people, two figures seated at it, one writing: a signing, a negotiation, a late meeting. With shot \"page\" and \"paper\" set to a document scene's id, the camera goes close on that real page lying on the desk (for \"they signed\", \"the letter said\"). room \"hotel\" is the same desk in a hotel room (papered walls, a curtained window at night, a globe lamp), for a meeting at a hotel, so that it does not look like the study", page: true,
    views: { wide: "the desk and its pool of light", lamp: "close on the lamp and the papers", over: "over one sitter's shoulder at the other", desk: "low along the desk, at the hands", high: "from straight above", far: "the whole room, the desk small in it" },
    needs: { over: (x) => !!x.people },
    options: { room: ["study", "hotel"] } },
  // A flag says whose ships these are, so it is a claim like any other: none unless the words name the navy.
  warship: { what: "one to three gunboats of about 1900 at anchor off a tropical coast with a small port (warships sent, a blockade, a fleet off a port). flag is the ensign they fly: only the navy the narration names, and \"none\" when it names nobody or a navy that is not in the list", years: [1875, 1925],
    options: { flag: ["none", "american", "british", "french", "russian", "dutch"] },
    views: { wide: "the ships from the air", bow: "low on the water, the bow coming at us", broadside: "gliding along her side", high: "looking down on the fleet", horizon: "dark shapes far out" } },
  chamber: { what: "the United States Senate in session, its chamber drawn from photographs of about 1880 and 1901: a senator speaking on his feet, the others listening or writing at their desks, the presiding officer and clerks, visitors in the gallery (a debate, a vote, a treaty ratified). It is that room and no other: never the House of Representatives, a state legislature or another country's parliament",
    from: ["photographs of the Senate's chamber, about 1880 and 1901"], years: [1859, 1949], views: { wide: "from the gallery, the glass ceiling and then down to the floor", rostrum: "from a seat, at the presiding officer and the clerks", speaker: "from the presiding officer's side, at the house", members: "along the rows of faces, the senator speaking among them", high: "from high in the gallery, the whole floor" } },
  commons: { what: "Britain's House of Commons sitting, its chamber as rebuilt in 1950 and drawn from photographs: the two sides facing each other on green benches, a minister on his feet at the despatch box, the Speaker in the canopied chair, the clerks at the table (a statement, a question, a debate, a vote). It is that room and no other: never the House of Lords, another country's parliament, or the Commons before 1950",
    from: ["photographs of the chamber as rebuilt in 1950"], years: [1950, 2030], views: { wide: "from the far end, the whole House towards the Speaker's chair", box: "close, at the minister at the despatch box and the benches behind", questions: "across the floor, at a member on his feet asking", high: "from the gallery, down the whole floor" } },
  westminster: { what: "the Houses of Parliament in London from the Thames at nightfall: the clock tower with its lit dials, the long river front, lights on the water (London as the seat of government, Parliament sitting, a decision taken in London). It is that building and no other",
    years: [1860, 2030], views: { wide: "from the water, the clock tower and the whole river front", clock: "up at the clock tower" } },
  street: { what: "a town street with gas lamps and wagons, running to a church (daily life, a protest or a proclamation, an occupation, a city before or after an event). crowd \"few\" is passers-by, \"crowd\" a gathering round a speaker, \"troops\" a column marching in, \"none\" a deserted street. style \"european\" is stone and brick with mansard roofs, \"colonial\" painted walls, shutters and balconies (Latin America, the Caribbean, colonial ports)",
    years: [1840, 1930], varies: true,
    views: { wide: "down the street at head height", high: "from an upper window", low: "from the cobbles", side: "gliding past the house fronts", back: "the other way, from behind the speaker or the marchers", tower: "up at the church" },
    needs: { side: (x) => x.crowd !== "crowd", tower: fewPeople },
    options: { style: ["european", "colonial"], crowd: CROWD, time: TIME } },
  harbour: { what: "a stone quay with warehouses, cranes and cargo and a ship alongside (trade, emigration, an arrival or a departure, an expedition). ship \"steam\" is a steamer (about 1875 to 1935), \"sail\" a three-masted ship (about 1600 to 1870). crowd \"few\" is dockers at work, \"crowd\" people waiting to board or greeting a ship, \"troops\" a column embarking, \"none\" an idle port. land \"jungle\" is a tropical port (painted sheds, jungle hills across the water: the Caribbean, Panama, West Africa)",
    years: [1600, 1935], varies: true,
    views: { wide: "along the quay to the ship", high: "from a warehouse roof", water: "from the water, the bow above us", cargo: "low between the crates and barrels", across: "the whole ship from across the basin", gangway: "at the foot of the gangway" },
    needs: { water: fewPeople, across: fewPeople, gangway: (x) => x.crowd !== "troops" },
    options: { ship: ["steam", "sail"], crowd: CROWD, time: TIME, land: ["temperate", "jungle"] } },
  dig: { what: "a great canal or railway cutting through the hills: terraces, a bucket excavator, small steam engines with dump cars, gangs of labourers. state \"working\" is the work going on, \"abandoned\" the same cutting years later (nobody there, the machines rusted and overgrown). The cameras are the same for both, so a scene of each with the same view and place shows what became of it. land \"jungle\" is red earth and rain forest (Panama), \"dry\" sand and scrub (Suez)",
    years: [1860, 1914], varies: true, states: true,
    views: { wide: "down the length of the cutting", high: "from the hill above, all the terraces", floor: "on the floor beside the track, the engine coming at us", machine: "at the feet of the excavator", bench: "along a terrace, the track running away", rim: "from the edge of the trees, across to the other side" },
    options: { state: ["working", "abandoned"], land: ["jungle", "dry"] } },
  march: { what: "a column of soldiers marching along a railway line through the jungle, telegraph poles beside it, forest closing in and hills in the haze (troops on the move, an army moving up the line, soldiers sent across a country)",
    years: [1850, 1945], varies: true,
    views: { wide: "ahead of the column, looking down the line", low: "on the ballast, the boots coming at us", high: "from the trees, the whole column", side: "gliding past the ranks" } },
  town: { what: "a real city from the air, built from its street plan on today's OpenStreetMap: painted houses under tile roofs, squares with trees, the sea if it has one, sun and haze (where something happened in a city). It needs lon, lat and radius; year caps the storeys of a past one, glow lights the square at the focus red. Only for a warm, low-built town whose streets survive roughly as they were: never open country, or a city rebuilt since",
    where: true, views: { wide: "drifting round and in from high up", low: "lower over the roofs", high: "almost straight down" } },
  hotel: { what: "the front of a grand city hotel of about 1900 at night (brick and stone, a dozen storeys, corner towers, gas lamps and cabs on the avenue below); the camera rises from the street to one lit window high up, where a meeting is (a meeting in a named hotel, a guest arriving)",
    years: [1870, 1935], views: { rise: "from the avenue up to the lit window", street: "across the avenue at the entrance", window: "close on the lit window" } },
  station: { what: "a city railway station of about 1900 at night, inside its iron train shed: a steam train just in at the platform with lit coaches and steam rising, gas lamps, porters and luggage, and near the camera one man meeting two who have just stepped off (an arrival by train, someone met at the station, a departure)",
    years: [1850, 1935], views: { platform: "down the platform towards the engine, past the meeting", meet: "close on the three men by the train", wide: "high, from the end of the shed" } },
  gold: { what: "a close-up of a fortune on a strongroom table in lamplight: stacked gold bars, sacks of coin with one spilled open (a price paid in gold, a treasury, a payment; put the sum in figure)",
    views: { push: "slowly in over the table", slide: "along the bars", top: "from above" } },
};
// Sets of your own: a place or an event rebuilt for one film, kept with the films (projects/_sets/) and not with the engine, so that
// nobody reads there what a film will be about. `sets.json` lists them as above ("only": true for one story's), and each has its script
// <name>.py beside it, which may import the engine's modules (common.py, kit.py). A set that cannot be used is left out, and says why.
export const OWN = process.env.OWN_SETS || path.resolve(here, "../../projects/_sets");
export function ownSets(dir, taken = {}) {
  const f = path.join(dir, "sets.json"), out = {}; if (!fs.existsSync(f)) return out;
  let list; try { list = JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { console.warn(`Your own 3D sets are left out: ${f} cannot be read (${e.message})`); return out; }
  for (const [k, v] of Object.entries(list)) {
    const script = path.join(dir, `${k}.py`);
    const why = !/^[a-z][a-z0-9_]*$/.test(k) ? "its name may have only small letters, digits and _" : taken[k] ? "the engine has a set of that name" : !v?.what || !Object.keys(v.views ?? {}).length ? "it needs \"what\" and \"views\"" : !fs.existsSync(script) ? `there is no ${k}.py beside sets.json` : "";
    if (why) console.warn(`Your own 3D set "${k}" is left out: ${why}`); else out[k] = { ...v, script };
  }
  return out;
}
// Read again when that folder changed: the Studio runs for days, and a set made meanwhile is there without a restart.
let mine = [], read = "";
export function freshSets() {
  const at = [OWN, path.join(OWN, "sets.json")].map((f) => (fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0)).join(); if (at === read) return SETS;
  for (const k of mine) delete SETS[k]; const own = ownSets(OWN, SETS); mine = Object.keys(own); read = at; return Object.assign(SETS, own);
}
freshSets();
export const pageShot = (x) => x.set === "study" && x.shot === "page" && !!x.paper;
export const yearsFor = (set, spec = {}) => (set === "harbour" ? (spec.ship === "sail" ? [1600, 1875] : [1870, 1935]) : set === "dig" && spec.state === "abandoned" ? [1865, 1935] : set === "warship" && spec.flag === "russian" ? [1875, 1917] : SETS[set]?.years ?? null);

// Where a planned town is, or null when nobody said: 0, 0 is what an empty field gives, and is open sea.
export const whereSpec = (x) => (Number.isFinite(x.lon) && Number.isFinite(x.lat) && Math.abs(x.lon) <= 180 && Math.abs(x.lat) <= 85 && (x.lon || x.lat)
  ? { lon: x.lon, lat: x.lat, radius: Math.min(2500, Math.max(400, Math.round(x.radius || 900))), ...(x.year > 0 ? { year: Math.round(x.year) } : {}), glow: !!x.glow } : null);

export const scriptFor = (set) => SETS[set]?.script ?? path.join(here, `${set}.py`);
export function specFor(project, scene3d, assets) {
  const page = scene3d.paper && assets[scene3d.paper]?.images?.[0];
  const { date, place, figure, lines, say, ...drawn } = scene3d;
  // A Short (tools/shorts.mjs leaves a short.json in its folder) is drawn upright.
  // A town is built from the street plan kept for its area (tools/maps/city.mjs); render.mjs turns it into the set's city file.
  const osm = planFor(scene3d, project);
  return { ...drawn, ...(fs.existsSync(path.join(project, "short.json")) ? { tall: true } : {}), paper: page ? path.join(project, "assets", page) : undefined, ...(osm ? { osm } : {}) };
}
export const fingerprint = (spec, quality, samples = QUALITY[quality].samples) => sum((page, src, shared) => [2, { ...spec, paper: page }, Number(samples), QUALITY[quality].percent, src, shared], spec);
// What it shows, whatever the size or quality: the same for a draft and for the finished clip.
export const lookKey = (spec) => sum((page, src, shared) => ["look", { ...spec, paper: page }, src, shared], spec);
function sum(parts, spec) {
  const src = fs.readFileSync(scriptFor(spec.set), "utf8");
  // The modules it imports from its own folder or this one (common.py, kit.py), and theirs.
  const mods = new Set(), follow = (text) => { for (const [, m] of text.matchAll(/^from (\w+) import/gm)) { const f = [path.dirname(scriptFor(spec.set)), here].map((d) => path.join(d, `${m}.py`)).find((x) => fs.existsSync(x)); if (f && !mods.has(f)) { mods.add(f); follow(fs.readFileSync(f, "utf8")); } } };
  follow(src);
  const shared = [...mods].map((f) => fs.readFileSync(f, "utf8")).join("");
  const page = spec.paper && fs.existsSync(spec.paper) ? crypto.createHash("sha256").update(fs.readFileSync(spec.paper)).digest("hex") : null;
  return crypto.createHash("sha256").update(JSON.stringify(parts(page, src, shared))).digest("hex").slice(0, 16);
}
export function readManifest(project, quality) {
  const f = path.join(project, "assets", QUALITY[quality].dir, "render3d.json");
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {};
}
// Is the kept clip of this quality right for a shot of `seconds`?
export function isCurrent(project, id, spec, seconds, quality, samples) {
  const m = readManifest(project, quality)[id];
  return !!m && fs.existsSync(path.join(project, "assets", QUALITY[quality].dir, `${id}.mp4`)) && m.hash === fingerprint(spec, quality, samples)
    && m.seconds >= seconds + 0.1 && m.seconds <= seconds + 1.5;
}
// The clip to play: the finished one, else a current draft, else a finished one of the same set that is out of date,
// else none (the set is then drawn live, if it can be). { file, state: "final" | "draft" | "old" | "live" }
export function clipFor(project, id, scene3d, seconds, assets) {
  const at = (q) => path.join(project, "assets", QUALITY[q].dir, `${id}.mp4`);
  if (!fs.existsSync(scriptFor(scene3d.set))) return { file: null, state: "live" };
  const spec = specFor(project, scene3d, assets);
  for (const q of ["final", "draft"]) if (isCurrent(project, id, spec, seconds, q)) return { file: at(q), state: q };
  return fs.existsSync(at("final")) && readManifest(project, "final")[id]?.set === scene3d.set ? { file: at("final"), state: "old" } : { file: null, state: "live" };
}
