// Holds the shot plan to the channel's target mix, and asks what the story would want in 3D if anything could be built.
// One request, after the 3D sets and film are planned: a stage of the script agent (run.mjs). What it
// proposes goes through the rules in tools/lib/target.mjs before the plan changes.
import { SETS } from "../render3d/clips.mjs";
import { counted, heard, mixOf } from "../lib/target.mjs";
import { filmList } from "./film.mjs";
import { KINDS, kindOf, sceneSeconds } from "../lib/mix.mjs";

export const setsText = (sets = SETS) => Object.entries(sets).map(([k, v]) => `- ${k}${v.years ? ` (about ${v.years.join(" to ")})` : ""}: ${v.what}. Views: ${Object.entries(v.views).map(([n, d]) => `${n} (${d})`).join(", ")}.`).join("\n");

// How many pictures of each kind would close the gap, at the length a shot has in this film.
export function gaps(target, shares, seconds, shots) {
  const len = seconds / Math.max(1, shots);
  return Object.keys(KINDS).map((k) => ({ kind: k, target: Math.round(target[k]), now: Math.round(shares[k]), shots: Math.round(((target[k] - shares[k]) / 100) * seconds / len) }));
}

export async function askTarget({ scenes, lines, facts, outline, target, yours = new Set(), films = null, sets = SETS, unbuilt = 0 }) {
  const [{ call }, { TargetPlan }] = await Promise.all([import("./lib.mjs"), import("./schemas.mjs")]);
  const shown = counted(scenes), secs = sceneSeconds(shown, lines), words = heard(scenes, lines), seconds = secs.reduce((a, b) => a + b, 0);
  const g = target && gaps(target, mixOf(scenes, lines), seconds, scenes.length), few = new Set(g?.filter((x) => x.shots >= 1).map((x) => x.kind) ?? []), short3d = g?.find((x) => x.kind === "3d").shots ?? 0, none = "leave the list empty: there are enough.";
  // `unbuilt`: the 3D scenes the target wants and no set can give, which only new ones can.
  const ideas = Math.min(16, Math.max(4, short3d + 2, unbuilt)), used = new Set(scenes.filter((s) => s.scene3d).map((s) => `${s.scene3d.set}${s.scene3d.state ? ` ${s.scene3d.state}` : ""} ${s.scene3d.view}`));
  const r = await call({
    stage: "target", effort: "medium", schema: TargetPlan,
    system: "You are the visual director of a narrated history channel, looking at the whole film's shot plan before it is made. You hold it to the channel's target without ever putting a picture on screen that does not show what is being said.",
    prompt: `${target ? `The channel sets a target for how screen time is shared. This is the plan against it, in percent, with how many shots of this film's usual length would close each gap (minus: too many):
${g.map((x) => `- ${KINDS[x.kind].name} (${x.kind}): target ${x.target}, plan ${x.now}, ${x.shots > 0 ? `+${x.shots}` : x.shots} shots`).join("\n")}

1. Close the gaps where the story allows it. Look at every shot again, not only the ones first thought of, and take pictures from the kinds there are too many of.${few.size ? ` Go through the shots of those kinds one by one, and offer a change for each that another kind would show as well or better: enough to close the gap, if the story has that many. A few more than needed is right, since some will turn out not to fit.` : " Nothing is short by a whole shot: leave the lists of changes empty."}
- staged: ${!few.has("3d") ? none : !Object.keys(sets).length ? "leave the list empty: no set fits this film yet. What it needs in 3D belongs in ideas." : `a shot of any kind (a photo, a page, a map, a card) that one of the 3D sets below would show better. Only where the set truly shows the moment, at a time it fits. Who and what is in the picture must match the words: no crowd, troops or ships the narration does not mention, and no flag on a ship whose navy it does not name. The stamp's date and place, and any figure and lines, repeat what is said in or before that shot. A quotation that leaves its card keeps its words: put them in lines (they may stand without a figure).`}
- photos: ${!few.has("photos") ? none : `a card, chart or page that a real photo would show as well: give what it shows and 2 to 6 words that would find it in an archive. Only a person, place or event that was really photographed, and only where a photo is likely to be free to use: taken before about 1930, or by a government (the White House, the armed forces, a canal authority). Not a press photo of a recent event.`}
- film: ${!few.has("footage") ? none : !films ? "a photo shot whose subject a camera plausibly filmed, from 1895 on: 2 to 6 words as an archive would catalogue it, and the years. The photo stays if nothing is found." : films.length ? 'real film of the story is the strongest proof the channel has, so look for a place for every film in <film> first: a photo, card or page shot it could play instead of. Give its id in film, and for a shot that is not a photo now, asset_needed and asset_query for a photo of the same subject. The archives were searched, and this is all that is left of it. "period" film was not shot at the event: only over words about the place or the time in general.' : "leave this list empty: the archives were searched, and there is no more film."}
- maps: ${!few.has("maps") ? none : "a shot whose words tell where something is, how far, or who moved where, when a map would make that clear at a glance. Accurate coordinates, only places the words or their facts name. No border or front may be drawn here."}
Shots marked fixed were chosen by the maker of the film: never change them.
Never take a page away while the narrator reads from it, or a number card when the number is the point. Put the strongest change first. What does not fit stays as it is: an honest gap is better than a wrong picture.

2. reasons: for each kind you leave more than about 5 percent off its target, one plain sentence on why. Name what is missing (a set nobody has built, a person nobody photographed), not the rule.

3. ` : `The channel has set no target for screen time: leave staged, photos, film, maps and reasons empty.

`}ideas: what this story wants in 3D if anything could be built. Forget the sets there are. It may be any place, machine, object, landscape, crowd or event, of any time; a cutaway, a thing seen growing or falling apart, two places compared at one scale, a number turned into something you can see. Suggest up to ${ideas}, best first, and fewer if fewer are strong.
- Choose the moments that carry the film and that a photo, page or map cannot show: nobody took the picture, it happened inside something, it took years, or its size is the point. Each belongs to one shot below, by id.
- shows: what is in the picture and what the camera does, in 2 or 3 sentences, plainly enough for somebody to build it.
- why: what the viewer understands from it that the picture planned now does not give.
- evidence: the real photos, film, plans or records that show how this very place, thing or event looked at that time, as an archive would catalogue them, and which archive likely has them. The scene is rebuilt from them, so a moment that nothing shows is not suggested: a painting made long afterwards is no record, and a general picture of such a place or such a thing is not evidence of this one. For a place as it is today, name recent photos or film of it.
- known: what the facts settle about how it looked, and fact_ids. guessed: what would have to be imagined, honestly; a scene that is mostly guessed must say so. Never suggest one that would show a disputed claim as if it were certain.
- reuse: other stories of this channel that the same scene would serve, in a few words; empty if it serves only this film.
People are faceless figures in a simple model style, and every 3D scene is labelled as a reconstruction.

<sets_built_so_far>
${setsText(sets) || "none yet"}
</sets_built_so_far>
Views already in this film, not to be used again: ${[...used].join(", ") || "none"}.

${films?.length ? `<film>
${filmList(films)}
</film>

` : ""}Central question: ${outline.central_question}

<shots>
${JSON.stringify(shown.map((s, i) => ({ id: s.id, kind: kindOf(s.visual), visual: s.visual, ...(yours.has(s.id) ? { fixed: true } : {}), seconds: Math.round(secs[i]), says: words[s.id] ?? "", shows: s.scene3d ? `${s.scene3d.set}, ${s.scene3d.view}` : s.asset_needed || (s.on_screen_text ?? []).join(" / ") || s.map?.label || s.org?.title || s.description })))}
</shots>

<facts>
${JSON.stringify(facts.map(({ id, claim, disputed }) => ({ id, claim, ...(disputed ? { disputed } : {}) })))}
</facts>`,
  });
  return { ...r.parsed, ideas: r.parsed.ideas.slice(0, ideas) };
}
