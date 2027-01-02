import { z } from "zod";
import { SETS } from "../render3d/clips.mjs";

export const FactSheet = z.object({
  sources: z.array(z.object({
    id: z.string().describe("S1, S2, ..."),
    title: z.string(),
    url: z.string(),
    publisher: z.string(),
    kind: z.enum(["primary_document", "government", "scholarly", "journalism", "reference", "other"]),
    scan_url: z.string().describe("For a primary document: URL of a scan of the original printed page or item (archive.org, Wikisource page scan, Library of Congress, National Archives), or empty"),
  })),
  facts: z.array(z.object({
    id: z.string().describe("F1, F2, ..."),
    claim: z.string().describe("One self-contained factual statement"),
    evidence: z.string().describe("Exact words from the source that support the claim"),
    source_ids: z.array(z.string()),
    when: z.string().describe("Date or period the fact is about, or empty"),
    confidence: z.enum(["high", "medium", "low"]),
    disputed: z.boolean(),
    note: z.string().describe("Caveats, competing figures, who disputes it; empty if none"),
  })),
  posts: z.array(z.object({
    id: z.string().describe("P1, P2, ..."),
    url: z.string().describe("The full address of the one post, as given in the dossier"),
    author: z.string(),
    date: z.string(),
    text: z.string().describe("Its exact words, in the original language"),
    fact_ids: z.array(z.string()).describe("The facts it supports"),
  })).describe("The dossier's Posts section; empty if it says none"),
  open_questions: z.array(z.string()).describe("Things the research could not confirm"),
});

const Device = z.enum(["hook", "question", "claim", "quote", "plant", "payoff", "tease", "transition", "counterpoint", "close"]);

export const Script = z.object({
  title_options: z.array(z.string()),
  thumbnail_text_options: z.array(z.string()),
  central_question: z.string(),
  one_line_answer: z.string(),
  chapters: z.array(z.object({
    title: z.string(),
    lines: z.array(z.object({
      id: z.string().describe("L1, L2, ... numbered across the whole script"),
      text: z.string().describe("Narration, one to three sentences"),
      fact_ids: z.array(z.string()).describe("Every fact this line relies on; empty only for lines with no factual content"),
      device: Device,
    })),
  })),
  plants: z.array(z.object({
    plant_line: z.string(),
    payoff_line: z.string(),
    what: z.string(),
  })),
});

// Long-form: the outline splits the video into chapters before any narration is written. What makes people click and stay is
// settled here, first: the promise, the scene to open on, and who the film follows (tools/lib/retention.mjs).
export const Outline = z.object({
  title_options: z.array(z.string()),
  thumbnail_text_options: z.array(z.string()),
  central_question: z.string(),
  one_line_answer: z.string(),
  opening: z.object({
    scene: z.string().describe("The strongest scene in the whole story, wherever it falls in time: who does what, where, and how someone takes it"),
    fact_ids: z.array(z.string()).describe("The facts it rests on"),
    why: z.string().describe("Why this one, and which other scene it beat, one sentence"),
  }),
  cast: z.array(z.object({
    name: z.string(),
    who: z.string().describe("Who they are, in the few words a viewer hears the first time"),
    lead: z.boolean().describe("true for the one or two people the film follows"),
  })).describe("The only people named in the narration, most important first"),
  official: z.object({
    account: z.string().describe("What was said in public at the time, or is still said, that the evidence contradicts: as its speaker would put it. Empty if the facts hold no such account"),
    said_by: z.string().describe("Who said it, or empty"),
    fact_ids: z.array(z.string()).describe("The facts that record it being said; empty if there is none"),
    broken_by: z.array(z.string()).describe("The facts that contradict it; empty if there is none"),
  }),
  pattern: z.object({
    what: z.string().describe("Something that happens the same way more than once in the story, in one plain sentence. Empty if the facts show it only once"),
    cases: z.array(z.object({ chapter: z.string(), what: z.string().describe("What happens this time, one sentence"), fact_ids: z.array(z.string()) })).describe("Each time it happens, in the order of the film; empty if there is no pattern"),
  }),
  sides: z.array(z.object({
    name: z.string().describe("The side in one or two words, as the narration will call it, e.g. 'Panama'"),
    countries: z.array(z.string()).describe("The countries that are this side, by today's name; empty if it is not a state"),
    also: z.array(z.string()).describe("Every other name for it that may stand on a map, a card or under a photo: the state of the time, its people ('Panamanian'), its capital, its leading people"),
  })).describe("The 2 to 4 sides whose contest the story is, the one it is most about first: each has one colour through the film. Empty if there is no contest, or if it is not clear who is on which side. Land that is disputed belongs to no side"),
  moments: z.array(z.object({
    id: z.string().describe("M1, M2, ... in the order of time"),
    date: z.string().describe("As the facts give it, always with the year: '3 November 1903', 'June 1794' or '1902'"),
    event: z.string().describe("What happens to the land then, as a plain sentence of at most 6 words, e.g. 'Panama declares independence'"),
    chapter: z.string().describe("The chapter that tells it, e.g. 'C2'"),
    center: z.array(z.number()).describe("[longitude, latitude] the map looks at"),
    span: z.number().describe("Degrees of longitude across the frame: 2 for a small island or a zone, 9 for a small country, 25 for a large one"),
    places: z.array(z.object({ name: z.string(), lon: z.number(), lat: z.number() })).describe("1 to 4 towns or islands that matter at this moment, with accurate coordinates"),
    holds: z.array(z.object({
      land: z.array(z.string()).describe("Countries by today's name, or an island or town exactly as it is named in places"),
      side: z.string().describe("The name of the side in sides that holds it from this moment on; empty if nobody does or it is disputed"),
    })).describe("Only the land whose holder changes at this moment. In the first: who holds what as the story begins, for all the land that changes hands later"),
    fact_ids: z.array(z.string()).describe("The facts that say so"),
  })).describe("The 3 to 6 dated moments at which land changes hands, for one map that comes back through the film. Empty if there are fewer than 3, or if the land can be named neither as a country with about today's borders nor as an island or town"),
  chapters: z.array(z.object({
    id: z.string().describe("C1, C2, ..."),
    title: z.string().describe("Short chapter title for YouTube chapters, max 6 words"),
    purpose: z.string().describe("What this chapter does for the story, one sentence"),
    beats: z.array(z.string()).describe("The specific events, documents or ideas in order, each one sentence"),
    fact_ids: z.array(z.string()).describe("Facts this chapter will draw on"),
    words: z.number().describe("Word budget for this chapter"),
    ends_with: z.string().describe("What failed, was refused or went wrong here, if the facts hold such a thing, and the tease that grows out of it and pulls into the next chapter"),
    gaps: z.array(z.string()).describe("Specific facts this chapter needs that the fact sheet lacks; empty if none"),
  })),
  plants: z.array(z.object({
    what: z.string(),
    plant_chapter: z.string(),
    payoff_chapter: z.string(),
  })),
});

// One chapter of narration. Line ids are chapter-scoped: C3-L1, C3-L2, ...
export const ChapterScript = z.object({
  lines: z.array(z.object({
    id: z.string().describe("<chapter id>-L1, <chapter id>-L2, ..."),
    text: z.string().describe("Narration, one to three sentences"),
    fact_ids: z.array(z.string()).describe("Every fact this line relies on; empty only for lines with no factual content"),
    device: Device,
  })),
});

export const FactCheck = z.object({
  lines: z.array(z.object({
    line_id: z.string(),
    verdict: z.enum(["supported", "overstated", "unsupported", "wrong", "no_claim"]),
    issue: z.string().describe("What is wrong, or empty"),
    fix: z.string().describe("Rewritten line that is accurate, or empty"),
    verified_at_source: z.boolean().describe("True if the source page was fetched and checked for this line"),
    read_at: z.string().describe("The address where the proof was read, if that is not the cited one; else empty"),
    also_rests_on: z.array(z.string()).describe("Ids of other facts of the sheet that the line needs and does not cite; usually empty"),
  })),
  summary: z.string(),
});

// Sentence-level scene plan. A scene starts at an exact phrase in a line and runs
// until the next scene starts, so a picture changes on the words it illustrates.
export const ChapterScenes = z.object({
  scenes: z.array(z.object({
    id: z.string().describe("<chapter id>-S1, <chapter id>-S2, ..."),
    line_id: z.string().describe("The line where this scene starts"),
    starts_at: z.string().describe("The first 3 to 6 words of the sentence or phrase where the picture changes, copied exactly from the line"),
    visual: z.enum(["map", "city", "document", "quote_card", "timeline", "archive_photo", "archive_footage", "title_card", "data_card", "org_chart", "post"]),
    description: z.string().describe("What is on screen and why it matches the words spoken over it"),
    on_screen_text: z.array(z.string()).describe("At most 3 short items; for archive_photo empty or one line"),
    asset_needed: z.string().describe("For archive_photo, archive_footage and document: the specific real item; else empty"),
    asset_query: z.string().describe("For archive_photo and document: 2 to 6 search words for an archive (Wikimedia Commons, Library of Congress, Internet Archive), e.g. 'Edward Grey portrait 1906'; else empty"),
    film: z.string().describe("For archive_footage: the id of a film in <film>, e.g. 'A1'; else empty"),
    quote: z.string().describe("For document: the exact words to highlight on the page, copied from a fact's evidence: the whole claim as it is being said, not only a name in it; else empty"),
    key: z.object({
      words: z.string().describe("1 to 4 consecutive words out of quote, spelled as they are there: the ones the whole passage turns on, e.g. 'in perpetuity'"),
      say: z.string().describe("2 to 5 consecutive words of the narration, copied exactly, at which they come; empty if the narrator says the words themselves"),
    }).nullable().describe("For document: these few words then fill the screen, lifted out of the marked line. Only where a handful of words is the point, for fewer than half of the pages, and in a scene of at least 6 seconds. It is the end of this page and never a scene of its own. Else null"),
    map: z.object({
      center: z.array(z.number()).describe("[longitude, latitude]"),
      span: z.number().describe("Degrees of longitude across the frame: 4 for a city region, 15 for a country, 40 for a region, 120 for a continent pair, 360 for the world"),
      places: z.array(z.object({ name: z.string(), lon: z.number(), lat: z.number() })),
      whole: z.string().describe("Today's name of a country that has to be seen whole together with the places, because the narration tells of its claim to one of them, its threat to it or its hold on it. The view widens to fit both. Else empty"),
      arrows: z.array(z.object({ from: z.string(), to: z.string() })).describe("Between place names listed above"),
      label: z.string().describe("Short map title or empty"),
      year: z.number().nullable().describe("The year the map shows, e.g. 1907; null for a present-day map. Period maps hide modern borders and later reservoirs"),
      regions: z.array(z.object({ name: z.string().describe("e.g. RUSSIAN EMPIRE, OTTOMAN EMPIRE, BRITISH INDIA"), lon: z.number(), lat: z.number() }))
        .describe("Large labels for the states or regions of that year, placed at their centre; no outlines"),
      lines: z.array(z.object({
        label: z.string().describe("Short label, e.g. '1907 Russian zone limit'; empty for none"),
        style: z.enum(["border", "treaty", "front", "route"]),
        points: z.array(z.object({ lon: z.number(), lat: z.number() })).describe("At least 2 points, in order, from places the cited facts name"),
        fact_ids: z.array(z.string()).describe("The facts that describe this line; a line without them is dropped"),
      })).describe("Only lines a cited fact describes (a treaty line through named towns, a frontier, a route); else empty"),
      fills: z.array(z.object({
        countries: z.array(z.string()).describe("Countries by today's name, e.g. ['Panama'], or ['Germany', 'Italy'] for one combined fill"),
        label: z.string().describe("Label at its centre, e.g. 'PANAMA'; empty for none (use none when map.regions already names it)"),
        color: z.enum(["red", "gold"]).describe("red for the subject; gold for a second party. In a film with <sides> each keeps its own colour whatever is chosen here"),
        say: z.string().describe("2 to 5 consecutive words of the narration, copied exactly, at which the fill appears; empty to appear at the start"),
        fact_ids: z.array(z.string()).describe("The facts that support this fill; required on a period map"),
      })).describe("Countries washed in colour as the narrator names them, drawn with TODAY's borders. On a period map, fill only a state whose borders then were about the same as today, with fact_ids; never an empire or a state that no longer exists (label those with regions). Else empty"),
      dive: z.object({
        place: z.string().describe("The one place it goes to, exactly as it is named in places"),
        span: z.number().describe("Degrees of longitude across the frame down there: 0.7 for a small island or a town, 2 for a bay or a large island, 5 for a province"),
        say: z.string().describe("2 to 5 consecutive words of the narration, copied exactly, at which the camera goes down: usually the place's name"),
      }).nullable().describe("The map holds wide, then goes down fast to one exact place: only where the narration goes from the region to that place in this scene, and the scene lasts at least 5 seconds. Else null"),
      moment: z.object({
        id: z.string().describe("The id of a moment in <moments>, e.g. 'M2'"),
        say: z.string().describe("2 to 5 consecutive words of the narration, copied exactly, at which the land changes hands"),
      }).nullable().describe("This scene is that visit to the film's one map. Its view, places, colours and date come by themselves; give only arrows, drawn lines and further places here. Else null"),
    }).nullable().describe("Required for visual 'map'; for 'city', an optional fallback map; else null"),
    city: z.object({
      lon: z.number().describe("Longitude of the focus point: the square, building or quarter the narration is about"),
      lat: z.number().describe("Latitude of the focus point"),
      radius: z.number().describe("Metres of street plan around the focus: 600 for a square, 900 for an old quarter, 1500 for a city centre"),
      label: z.string().describe("Short label at the focus, only a name the cited facts support (e.g. 'Panama City'); empty for none"),
      glow: z.boolean().describe("A red glow at the focus: true only if the event being narrated happened at that exact point"),
      date: z.string().describe("Top-left stamp, e.g. '3 November 1903'; empty for none"),
      place: z.string().describe("Second line of the stamp, e.g. 'Panama declares independence'; empty for none"),
      year: z.number().nullable().describe("The year shown, e.g. 1903; null for the present. Before 1950, buildings are capped at 5 storeys"),
    }).nullable().describe("Required for visual 'city', else null"),
    post: z.object({
      post_id: z.string().describe("The id of a post in <posts>, e.g. 'P1'"),
      highlight: z.string().describe("3 to 12 consecutive words copied exactly from that post, in its own language"),
      say: z.string().describe("2 to 5 consecutive words of the narration line, copied exactly, at which they are highlighted"),
    }).nullable().describe("Required for visual 'post' (only when <posts> is given), else null"),
    org: z.object({
      title: z.string().describe("Short heading top left, e.g. 'Who signed for whom, 18 Nov 1903'; empty for none"),
      nodes: z.array(z.object({
        id: z.string().describe("Short id, e.g. 'hay'"),
        label: z.string().describe("A person, office or body, as the cited facts name it, e.g. 'John Hay'"),
        sub: z.string().describe("Role or one telling detail from the facts, e.g. 'Secretary of State'; empty for none"),
        parent: z.string().nullable().describe("The id this answers to or acts for; null for a top box"),
        link: z.enum(["solid", "dashed"]).describe("dashed for a contested, irregular or secret link (drawn red)"),
        link_label: z.string().describe("A few words on the link to the parent, e.g. 'no formal consent'; empty for none"),
      })).describe("2 to 10 boxes, at most 4 levels; several top boxes sit side by side"),
      highlights: z.array(z.object({ node: z.string(), say: z.string().describe("2 to 5 consecutive words of the narration, copied exactly, that name this box") }))
        .describe("Boxes that light up red as the narrator names them; else empty"),
      fact_ids: z.array(z.string()).describe("The facts every box and link rests on"),
    }).nullable().describe("Required for visual 'org_chart', else null"),
    fact_ids: z.array(z.string()).describe("The facts behind every number, date, name, label and border this scene shows; empty only if it shows none"),
    source_ids: z.array(z.string()),
  })),
});

export const Scenes = z.object({
  scenes: z.array(z.object({
    id: z.string().describe("SC1, SC2, ..."),
    line_ids: z.array(z.string()),
    visual: z.enum(["map", "document", "quote_card", "timeline", "archive_footage", "archive_photo", "broll", "title_card", "data_card", "news_clip"]),
    description: z.string().describe("What is on screen and how it moves"),
    on_screen_text: z.array(z.string()),
    places: z.array(z.string()).describe("Place names for map scenes, else empty"),
    asset_needed: z.string().describe("The specific real asset to find, e.g. a named document page or archive photo; empty if drawn in code"),
    source_ids: z.array(z.string()),
  })),
});

// Cross-chapter check on the finished script: does every planned setup pay off?
export const Continuity = z.object({
  plants: z.array(z.object({
    what: z.string(),
    status: z.enum(["lands", "planted_only", "payoff_only", "missing"]),
    plant_line: z.string().describe("Line id of the setup, or empty"),
    payoff_line: z.string().describe("Line id of the payoff, or empty"),
    fix: z.string().describe("If it does not land: the smallest change, quoting the line to change; else empty"),
  })),
  other_issues: z.array(z.string()).describe("Repeated points across chapters, dangling references, contradictions between chapters; empty if none"),
});

// The story checks (tools/script-agent/story.mjs): the plan before writing, then the script as a first-time viewer hears it.
export const OutlineCheck = z.object({
  questions: z.array(z.object({
    question: z.string(),
    state: z.enum(["covered", "no_beat", "no_fact"]),
    chapter: z.string().describe("The chapter that answers it, or should"),
    fact_ids: z.array(z.string()).describe("The facts that answer it; empty for no_fact"),
    beat: z.string().describe("no_beat and no_fact: the beat to add, one sentence; else empty"),
    after: z.number().describe("The number of the beat it goes after; 0 for first in the chapter"),
    gap: z.string().describe("no_fact: exactly what to find out; else empty"),
  })).describe("4 to 8, in the order the film should answer them"),
  leave_out: z.array(z.object({ chapter: z.string(), beat: z.number().describe("The beat's number in the plan"), why: z.string() })),
});
export const ViewerRead = z.object({
  question: z.string(),
  answer: z.string(),
  answered: z.enum(["yes", "partly", "no"]),
  gaps: z.array(z.object({
    kind: z.enum(["unanswered", "unexplained", "motive", "unfinished", "order"]),
    line: z.string().describe("The id of the line where it is noticed"),
    what: z.string().describe("The question the viewer is left with"),
    why: z.string().describe("Why the main question needs it, one sentence"),
  })),
  ending: z.string(),
});
export const StorySort = z.object({
  gaps: z.array(z.object({
    gap: z.number().describe("The number of the viewer's question; 0 for one they did not notice"),
    what: z.string().describe("The question, in plain words"),
    why: z.string(),
    state: z.enum(["answered", "have_fact", "no_fact", "on_purpose"]),
    weakens: z.boolean(),
    line: z.string(),
    fact_ids: z.array(z.string()),
    fix: z.string(),
  })),
});

// The check of what is written on screen (tools/script-agent/onscreen.mjs).
export const ScreenCheck = z.object({
  items: z.array(z.object({
    item: z.string().describe("The item's id, e.g. 'C1-S3#2'"),
    verdict: z.enum(["supported", "overstated", "unsupported", "wrong", "no_claim"]),
    fact_ids: z.array(z.string()).describe("The facts that carry it; empty only for no_claim or when none does"),
    issue: z.string().describe("What is wrong, or empty"),
    fix: z.string().describe("The item as the facts allow it, no longer than it is now; empty if it is right or must simply go"),
  })).describe("Every item, in order"),
});

// A moment staged in one of the 3D sets (tools/render3d/clips.mjs).
const Staged = {
  scene_id: z.string().describe("An archive_photo or text-card scene to stage as an illustrative 3D set"),
  set: z.enum(Object.keys(SETS)).describe("One of the sets described in the request"),
  view: z.enum([...new Set(Object.values(SETS).flatMap((s) => Object.keys(s.views)))]).describe("The camera, one of that set's views in the request; not one already used for that set"),
  style: z.enum(SETS.street.options.style).describe("street only: the kind of town"),
  crowd: z.enum(SETS.street.options.crowd).describe("street and harbour only: who is there; must match what the narration says"),
  time: z.enum(SETS.street.options.time).describe("street and harbour only: night only if the narration says so, or the moment is secret or hushed"),
  ship: z.enum(SETS.harbour.options.ship).describe("harbour only: steam from about 1870, sail before"),
  state: z.enum(SETS.dig.options.state).describe("dig only: the work going on, or the cutting years after it stopped"),
  land: z.enum([...new Set([...SETS.dig.options.land, ...SETS.harbour.options.land])]).describe("dig: jungle, or dry for desert and scrub; harbour: jungle for a tropical port, else temperate"),
  people: z.boolean().describe("study only: two figures seated at the desk (a signing or a meeting)"),
  shot: z.enum(["wide", "page"]).describe("study only: the room, or close on a page lying on the desk"),
  room: z.enum(SETS.study.options.room).describe("study only: hotel for a meeting at a hotel, else study"),
  paper: z.string().describe("study 'page' only: the id of a document scene whose real page lies on the desk; else empty"),
  ships: z.number().describe("warship only: 1 to 3; else 0"),
  flag: z.enum(SETS.warship.options.flag).describe("warship only: the navy the narration says these ships belong to; none if it does not say, or if that navy is not in the list"),
  lon: z.number().describe("town only: longitude of the square, building or quarter the narration is about, accurate to about 100 metres; else 0"),
  lat: z.number().describe("town only: its latitude; else 0"),
  radius: z.number().describe("town only: metres of street plan around it: 600 for a square, 900 for an old quarter, 1500 for a town centre; else 0"),
  year: z.number().describe("town only: the year shown, which caps the storeys of an old town; 0 for the present or another set"),
  glow: z.boolean().describe("town only: a red light on the square at that point, only if the event being narrated happened exactly there"),
  date: z.string().describe("Top-left stamp, e.g. '18 November 1903'; only a date the narration gives"),
  place: z.string().describe("Second line of the stamp, e.g. 'Washington · John Hay's house'; only what the narration says"),
  figure: z.string().describe("A large number laid over the scene when a number is the point (e.g. '$25 million'); else empty"),
  lines: z.array(z.string()).describe("Up to 3 short lines, under the figure or on their own (the words of a quotation, with who said them), repeating the narration; else empty"),
  fact_ids: z.array(z.string()).describe("The facts the stamp, figure and lines rest on; empty only if there are none"),
};

// Real film, looked for before the shots are planned (film.mjs): what to look for, then what each reel shows.
export const FilmSubjects = z.object({
  subjects: z.array(z.object({
    subject: z.string().describe("What we hope to see, in 3 to 10 words"),
    line_ids: z.array(z.string()).describe("The lines of the script that talk about it"),
    year: z.number().nullable().describe("The year of the event those lines tell; null if they are about a place or thing"),
    years: z.array(z.number()).describe("[from, to]: the years in which film of it would still be honest to show here"),
    queries: z.array(z.string()).describe("1 to 4 searches of 2 to 4 words, most exact first, e.g. 'Roosevelt Panama', 'Culebra Cut'"),
  })).describe("Best first; empty if a camera saw none of it"),
});
export const FilmRead = z.object({
  films: z.array(z.object({
    subject: z.string().describe("The subject's id, e.g. 'T1'"),
    film: z.number().describe("The film's number within that subject"),
    shows: z.enum(["event", "period", "staged", "other"]),
    quote: z.string().describe("2 to 12 consecutive words copied exactly from the record that prove it; else empty"),
    place: z.string().describe("Where it was filmed, in the record's words; else empty"),
    name: z.string().describe("What is in the picture, 1 to 5 words of the record, for its label on screen; else empty"),
    what: z.string().describe("One plain sentence: what is in the picture, or what is wrong with it"),
  })).describe("Every film, best first within its subject"),
});

// The special shots, planned once over the whole video.
// Text cards get a backdrop: a photo or page from another scene, shown darkened behind the card.
// A few photo scenes get a footage query: tools/assets/footage.mjs then looks for real film (the photo is the fallback).
// Some photo or card scenes become illustrative 3D reconstructions (remotion/src/shots/Scene3D.tsx).
export const SpecialShots = z.object({
  backdrops: z.array(z.object({
    scene_id: z.string().describe("A text-card scene that is not staged in 3D"),
    backdrop: z.string().describe("The id of an archive_photo or document scene whose picture shows what this card is about"),
  })).describe("For each text card, the photo or page to show behind it; leave a card out when nothing fits"),
  footage: z.array(z.object({
    scene_id: z.string().describe("An archive_photo scene where real film would show the same subject"),
    film: z.string().describe("The id of a film in <film>, when that list is given; else empty"),
    query: z.string().describe("2 to 6 words naming the filmed subject as an archive would catalogue it, e.g. 'Panama Canal locks'"),
    years: z.array(z.number()).describe("[from, to]: the years the film should come from, around the event"),
  })).describe("A few photo scenes to try real archive film for (the photo stays if none is found); empty if none fit"),
  reconstructions: z.array(z.object(Staged)).describe("Moments to stage as illustrative 3D reconstructions, only where one of the sets fits"),
});

// The plan held to the target mix, and what the story would want in 3D (target.mjs).
export const TargetPlan = z.object({
  staged: z.array(z.object({ ...Staged, scene_id: z.string().describe("The shot to stage in one of the 3D sets"), why: z.string().describe("One sentence: why 3D shows this moment better than the picture planned now") })).describe("Shots to stage in a set that exists, strongest first; empty if none fit"),
  photos: z.array(z.object({
    scene_id: z.string().describe("A card, chart or page shot that becomes a real photo"),
    asset_needed: z.string().describe("The real person, place or event in the photo"),
    asset_query: z.string().describe("2 to 6 search words for an archive"),
    label: z.string().describe("Empty, unless this is the first time a person is seen (their name and who they were) or the photo shows another time or place than the words (what it shows, and its year)"),
    fact_ids: z.array(z.string()).describe("The facts the label rests on"),
    why: z.string().describe("One sentence"),
  })).describe("Strongest first; empty if none fit"),
  film: z.array(z.object({
    scene_id: z.string().describe("A photo, card or page shot that real film could play instead of"),
    film: z.string().describe("The id of a film in <film>, when that list is given; else empty"),
    query: z.string().describe("2 to 6 words naming the filmed subject as an archive would catalogue it"),
    years: z.array(z.number()).describe("[from, to]: around the event"),
    asset_needed: z.string().describe("When the shot is not a photo now: a real photo of the same subject, shown if the film cannot be used; else empty"),
    asset_query: z.string().describe("With it: 2 to 6 search words for an archive; else empty"),
    why: z.string().describe("One sentence"),
  })).describe("Strongest first; empty if none fit"),
  maps: z.array(z.object({
    scene_id: z.string().describe("A shot about a place, a distance or a movement that becomes a map"),
    label: z.string().describe("Short map title or empty"),
    center: z.array(z.number()).describe("[longitude, latitude]"),
    span: z.number().describe("Degrees of longitude across the frame: 4 for a city region, 15 for a country, 40 for a region, 120 for a continent pair"),
    year: z.number().nullable().describe("The year the map shows; null for a present-day map"),
    places: z.array(z.object({ name: z.string(), lon: z.number(), lat: z.number() })).describe("Only places the narration or its facts name, with accurate coordinates"),
    arrows: z.array(z.object({ from: z.string(), to: z.string() })).describe("Movements the narration tells, between place names listed above"),
    regions: z.array(z.object({ name: z.string(), lon: z.number(), lat: z.number() })).describe("Large labels for the states of that year, at their centre"),
    fact_ids: z.array(z.string()).describe("The facts the map rests on"),
    why: z.string().describe("One sentence"),
  })).describe("Strongest first; empty if none fit"),
  reasons: z.array(z.object({ kind: z.enum(["3d", "photos", "maps", "documents", "data", "footage", "quotes"]), why: z.string().describe("One plain sentence") })).describe("For each kind left well off its target: why"),
  ideas: z.array(z.object({
    scene_id: z.string().describe("The shot it would play in"),
    title: z.string().describe("3 to 8 words naming the scene, e.g. 'The Culebra Cut, year by year'"),
    shows: z.string().describe("What is in the picture and what the camera does, in 2 or 3 sentences"),
    why: z.string().describe("What the viewer understands from it that the planned picture does not give"),
    evidence: z.string().describe("The real photos, film, plans or records of this very place, thing or event to rebuild it from, as an archive would catalogue them, and where they likely are"),
    known: z.string().describe("What the facts settle about how it looked"),
    guessed: z.string().describe("What would have to be imagined; empty if nothing"),
    fact_ids: z.array(z.string()).describe("The facts it rests on"),
    reuse: z.string().describe("Other stories the same scene would serve, in a few words; empty for this film only"),
  })).describe("3D scenes the story wants, whether or not a set exists, best first"),
});

// Titles, thumbnails and description for the upload (tools/package.mjs builds the files).
export const UploadPackage = z.object({
  search: z.object({
    phrase: z.string().describe("2 to 4 words, lower case unless a name: what people type into YouTube's search to find this story"),
    why: z.string().describe("One short sentence: who would type it, and that the video answers it"),
  }),
  titles: z.array(z.object({
    text: z.string().describe("At most 70 characters, sentence or title case, no all caps, no emoji"),
    why: z.string().describe("One short sentence: what makes someone click, and why it is fair"),
    fact_ids: z.array(z.string()),
  })).describe("Exactly 3, each a different angle (the odd fact, the person, the plot). The third is the one for search"),
  thumbnails: z.array(z.object({
    id: z.enum(["A", "B", "C"]),
    layout: z.enum(["person", "scene", "document"]).describe("person: someone lifted off their photo beside the words; scene: one picture filling the frame; document: the real page with its quoted line marked"),
    person: z.string().describe("person only: the id of an archive_photo scene showing one person clearly; else empty"),
    ground: z.string().describe("person and scene: the id of a map, scene3d or archive_photo scene for the background; empty for a plain one"),
    pins: z.array(z.string()).describe("person over a map only: 1 to 3 places to circle on it, named exactly as that map names them; else empty"),
    page: z.string().describe("document only: the id of a document scene; else empty"),
    lines: z.array(z.string()).describe("1 to 3 lines, at most 3 words in all (4 if one is a number), plain and concrete, that complete the title instead of repeating it"),
    accent: z.number().describe("Which line (0, 1 or 2) sits on the coloured block: the surprising one"),
    side: z.enum(["left", "right"]).describe("Where the words go; left unless the picture needs it"),
    color: z.enum(["red", "gold"]),
    why: z.string(), fact_ids: z.array(z.string()),
  })).describe("Exactly 3, A, B and C, in different layouts where the pictures allow; A goes with the first title, B with the second, C with the third"),
  description: z.object({
    hook: z.string().describe("The first two lines, at most 150 characters: all most people see. The promise of the video, in plain words, with the main search phrase said once"),
    body: z.array(z.string()).describe("1 or 2 short paragraphs: who, what is at stake, what the video draws on. No spoiler of the final turn"),
  }),
  hashtags: z.array(z.string()).describe("Exactly 3, like #PanamaCanal"),
  tags: z.array(z.string()).describe("8 to 15 search phrases, the main one first: the people, places, treaty or event names, and the topic"),
  pinned_comment: z.string().describe("One question to start a discussion, 1 or 2 sentences, not asking for likes"),
  extra_chapters: z.array(z.object({ line_id: z.string(), title: z.string().describe("2 to 6 words") }))
    .describe("Only if the video has fewer than 3 chapters (YouTube needs 3 stamps): 2 to 4 more stops at turning points; else empty"),
});

// Shorts from a finished film (tools/script-agent/shorts.mjs), and the check of their lines.
export const ShortsPlan = z.object({
  shorts: z.array(z.object({
    title: z.string().describe("At most 60 characters, the odd true thing in plain words; no emoji, no all caps"),
    why: z.string().describe("One sentence: what this one tells that the others do not"),
    caption: z.string().describe("1 or 2 sentences to go with the post; no links, no 'link in bio'"),
    hashtags: z.array(z.string()).describe("3, like #Panama"),
    lines: z.array(z.object({ id: z.string().describe("L1, L2, ..."), text: z.string(), fact_ids: z.array(z.string()) })),
    scenes: z.array(z.object({
      line_id: z.string(),
      starts_at: z.string().describe("The 3 to 5 words where the picture changes, copied exactly from the line; empty for its start"),
      visual: z.enum(["same", "data_card", "timeline", "title_card"]).describe("same: the film picture named in 'from', as it is, which is nearly always the right one; else a new card, only where no picture fits"),
      from: z.string().describe("For 'same': a picture's id; else empty"),
      backdrop: z.string().describe("For a card: the id of an archive_photo or document picture to show darkened behind it; else empty"),
      on_screen_text: z.array(z.string()).describe("Up to 3 short items in this Short's own terms. A photo: empty, or one line the first time a person is seen, their name and who they are. data_card: the figure first, at most 12 characters, then what it counts. timeline: 'Nov 3: what happened'. A 3D scene or org chart: empty"),
    })),
    thumbnail: z.object({
      lines: z.array(z.string()).describe("2 or 3 lines, at most 5 words in all and 16 letters a line, plain and concrete: the oddest true thing in this Short, or the question it answers, without repeating the title. It may say no more than the lines do"),
      accent: z.number().describe("Which line (0, 1 or 2) sits on the coloured block: the surprising one"),
      picture: z.string().describe("The id of the picture under the words: one named in 'from' above, clear at a glance on a phone. A person, a 3D scene, film or a map with few names; a page only if nothing else fits"),
      person: z.string().describe("The id of an archive_photo picture named in 'from' above that shows one person clearly, large and alone: they are lifted off it and stand in front. Someone this Short is about, whose face goes with the words; else empty"),
      stand: z.enum(["left", "right"]).describe("person only: the side they stand on, so that they look into the picture"),
      pins: z.array(z.string()).describe("picture is a map from the film only: 1 to 3 places to circle on it, named exactly as that map names them; it is then drawn bright and close around them. The strongest cover is a person before such a map. Else empty"),
    }).describe("The upright cover people see before they play it"),
  })),
});
export const ShortsCheck = z.object({
  lines: z.array(z.object({
    line_id: z.string(), ok: z.boolean(),
    issue: z.string().describe("What the line says that its facts do not; empty if ok"),
    rewrite: z.string().describe("The line as the facts allow it; empty if ok"),
  })).describe("Every line, in order"),
  titles: z.array(z.object({ short_id: z.string(), ok: z.boolean(), issue: z.string(), rewrite: z.string().describe("Empty if ok") })).describe("Every Short's title, judged the same way"),
  thumbnails: z.array(z.object({ short_id: z.string(), ok: z.boolean(), issue: z.string().describe("Empty if ok") })).describe("The words on every Short's thumbnail, judged as a passer-by would take them. A question passes if the Short answers it"),
});

// A Short's story (tools/script-agent/shorts.mjs): what a first-time viewer is left asking, then the lines that answer it.
export const ShortView = z.object({
  story: z.string().describe("What this Short is about, in one sentence"),
  gaps: z.array(z.object({ line_id: z.string(), question: z.string().describe("What you are left asking, in plain words"), why: z.string().describe("Why the story needs it"),
    need: z.boolean().describe("True only if the story does not make sense, or its ending does not land, without the answer; false for something you would merely like to know") })).describe("Most important first, at most 5; empty if the story is whole"),
  hook_paid: z.boolean().describe("The end settles what the first line opened"),
  ending_lands: z.boolean().describe("The last line lands, with weight, for someone who heard only this Short"),
  ending: z.string().describe("One sentence on why the ending lands or does not"),
});
export const ShortFix = z.object({
  lines: z.array(z.object({ id: z.string(), text: z.string(), fact_ids: z.array(z.string()),
    for: z.string().describe("For a line you changed: the question it answers (Q1, Q2, ..., or END for the ending), or ROOM if it only gives up words to make room; empty if unchanged") })).describe("Every line, in order, changed or not"),
  closed: z.array(z.string()).describe("The questions now answered"),
  left: z.array(z.object({ question: z.string(), why: z.string().describe("Why it could not be answered: no fact, or no room") })),
});

// Ideas for films (tools/script-agent/ideas.mjs).
const Seen = z.array(z.object({ title: z.string(), publisher: z.string(), url: z.string().describe("The full address, starting with https://"), date: z.string().describe("When it was published, as given; else empty") }));
export const IdeaList = z.object({
  verdict: z.string().describe("1 or 2 plain sentences on the whole list: the strongest one and why. If nothing here is worth a film now, say so"),
  ideas: z.array(z.object({
    title: z.string().describe("Working title, at most 70 characters, plain words, no clickbait"),
    topic: z.string().describe("What the film is about, for the researcher: the event, place, people and years, 1 sentence, at most 300 characters"),
    angle: z.string().describe("The question the film answers and how it gets from today to the past and back, 1 or 2 sentences, at most 350 characters"),
    why: z.string().describe("Why someone would watch this now, 1 or 2 sentences"),
    current: z.object({ what: z.string().describe("What is happening now, 1 or 2 sentences with names; empty if there is nothing"), date: z.string().describe("YYYY-MM-DD or YYYY-MM of the latest development; else empty"), sources: Seen }),
    history: z.object({ what: z.string().describe("What happened then, 1 or 2 sentences"), when: z.string().describe("The year or years"), sources: Seen }),
    link: z.object({
      kind: z.enum(["direct", "cause", "parallel", "none"]).describe("direct: the same treaty, border, territory, company or claim is in dispute now. cause: a source says the past event helped bring today's situation about. parallel: they only look alike. none: no current event"),
      why: z.string().describe("How the one leads to the other, 1 or 2 sentences, no more than the source says"),
      quote: z.string().describe("The words in the source that make the link, copied exactly from the notes; empty if there are none"),
      sources: Seen.describe("Only sources that state the link themselves"),
    }),
    stays: z.object({ for: z.enum(["months", "weeks", "days"]).describe("How long people will still be following the news side"), why: z.string() }),
    make: z.object({
      sources: z.string().describe("Primary documents the film can rest on, named"),
      pictures: z.string().describe("Photos, film and documents likely to be free to use, and where"),
      maps: z.string().describe("What would work as a map or a 3D scene"),
    }),
    risks: z.array(z.string()).describe("What could go wrong: disputed facts, living people, thin pictures, a story told many times. Empty if none"),
    minutes: z.number().describe("The length the story carries, 5 to 35"),
    rivals: z.array(z.string()).describe("Ids of videos from the list given that tell the same story; else empty"),
  })),
});

// Is what the film says about the present still true? (tools/script-agent/news.mjs)
export const NewsCheck = z.object({
  summary: z.string().describe("1 or 2 plain sentences: what moved since the film was written, or that nothing did"),
  items: z.array(z.object({
    id: z.string().describe("The id of the line or text"),
    says: z.string().describe("The words that speak of the present, copied exactly"),
    status: z.enum(["holds", "changed", "unclear"]).describe("holds: a recent source bears it out. changed: it is no longer so. unclear: no recent source was found either way"),
    now: z.string().describe("How things stand, with the date, 1 sentence"),
    sources: Seen,
    rewrite: z.string().describe("For changed: the whole line as it should read now, same voice, no longer than it was; else empty"),
  })).describe("Only what speaks of the present or of something still going on. History is not listed"),
});

// The editor's look at a finished film (editor.mjs): first shot by shot, then the film as a whole.
const EditKind = z.enum(["match", "text", "picture", "repeat", "pace", "opening", "ending"]).describe("match: the picture does not fit what is said over it. text: words on screen are wrong, cut off, covered or too small. picture: it looks broken, empty, badly framed or unclear. repeat: seen before, with no reason. pace: too long, too short or too much at once. opening, ending: of the whole film");
const Weight = z.enum(["should", "could"]).describe("should: a careful viewer would notice, be confused or misled; it has to be answered before publishing. could: a suggestion the film does well enough without");
const Fix = z.string().describe("What to do instead, concretely, in 1 sentence, with means this film has: another picture, a map, a card, other words on screen, other timing");
export const EditorLook = z.object({
  shots: z.array(z.object({
    id: z.string(),
    shows: z.string().describe("What is really seen in the frames, in under 15 words. Not what was planned"),
    fits: z.enum(["yes", "partly", "no"]).describe("Whether that fits the words said over it"),
  })).describe("Every shot you were given, in order"),
  findings: z.array(z.object({ shot: z.string(), frame: z.number().describe("The number of the frame in which it shows"), kind: EditKind, weight: Weight,
    text: z.string().describe("What is wrong, in 1 or 2 plain sentences: what is seen, and what is said or meant"), fix: Fix })).describe("Only what is worth a change. Most shots have nothing"),
});
export const EditorCut = z.object({
  verdict: z.string().describe("2 or 3 plain sentences: is this film ready to publish, and what matters most"),
  opening: z.string().describe("Whether the first 30 seconds make a stranger stay, and why, 1 or 2 sentences"),
  ending: z.string().describe("Whether the ending lands, 1 or 2 sentences"),
  list: z.array(z.object({ n: z.number().describe("The number of the finding"), keep: z.boolean().describe("false if it is wrong, a matter of taste, or says the same as another"), weight: Weight, why: z.string().describe("Why it stays or goes, in under 20 words") })).describe("Every numbered finding"),
  more: z.array(z.object({ shot: z.string().describe("The shot where it shows, or where it starts"), kind: EditKind, weight: Weight, text: z.string(), fix: Fix })).describe("What only shows in the film as a whole. At most 8; none is a good answer"),
});
