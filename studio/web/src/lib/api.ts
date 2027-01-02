import { tool } from "@/lib/format";
import { useEffect, useSyncExternalStore } from "react";
import { QueryClient, useQuery } from "@tanstack/react-query";

export type Level = "ok" | "warn" | "fail" | "info";
export type Setup = { elevenlabs: boolean; claude: boolean; blender: boolean; ffmpeg: boolean; python: boolean; youtube: boolean };
export type Summary = { slug: string; topic: string | null; minutes: number | null; title: string; url?: string | null; seconds: number | null; at: number; stages: { id: string; state: string }[] | null; frame: string | null };
export type Last = { t: string; ms: number; status: string; error: string | null } | null;
export type Stage = { id: string; name: string; state: string; stale: string | null; when: string | null; fails: number; warns: number; spent: number | null; last: Last };
export type ShotInfo = { id: string; visual: string; chapter: string | null; from: number; frames: number; rendered: boolean; draft: boolean; three: string | null };
// With a path it is about one thing on screen or in a line, and can be answered "This is right"; `says` is the note without its check's name.
export type Note = { level: Level; text: string; tool?: string; step?: string | null; path?: string; item?: string; says?: string; say?: string };
export type Settled = { path: string; item: string; why: string; at: string };
// What you said was wrong while watching, and where it stands now: open, look (it may be right: say so) or closed.
export type MyNote = { id: string; at: string; text: string; what: string; shot: string; line: string | null; heard: string; state: string; now: "open" | "look" | "closed"; why: "changed" | "fixed" | "again" | "gone" | null; visual: string | null; frame: number | null; time: number | null; picture: number | null; video?: "in" | "waiting" | null; log: { at: string; what: string; text?: string }[] };
// One thing on the Corrections page: a note of yours, or something a check found.
export type Wrong = { kind: "note" | "screen" | "check" | "line"; id: string; level: Level; text: string; note?: MyNote; scene?: string; line?: string; path?: string; act?: string; read?: { line: string; text: string }[]; done?: boolean; at?: string; later?: boolean; news?: boolean };
// What is left before the upload, the same list on the Overview and on Publish (tools/lib/left.mjs).
export type ToDo = { id: "film" | "corrections" | "news" | "editor" | "package"; name: string; state: "ok" | "todo" | "off"; text: string };
// One step of making the film, and what does it (tools/lib/next.mjs). `then`: what comes after the one to do now.
export type StepButton = { label: string; action?: string; params?: Record<string, unknown>; to?: string; href?: string };
export type Step = { id: string; name: string; state: "ok" | "todo" | "fail" | "off"; title?: string; text?: string; buttons?: StepButton[]; soft?: boolean; need?: string };
export type NextStep = Step & { title: string; text: string; buttons: StepButton[]; then: string[] };
// A 3D shot and what you said of it (tools/lib/looks.mjs). `key` is the version you are shown.
export type Look3D = { id: string; line: string; set: string; view: string; key: string; state: "look" | "draft" | "redo" | "good"; clip: "final" | "draft" | "old" | "live"; lost: string | null; url: string | null; says: string; shows: string; said?: { verdict: "good" | "redo"; at: string; why: string; note: string | null; same: boolean } };
export type Run = { run: string; tool: string; stage: string; t: string; status: string; ms?: number; cost: number; argv: string[]; notes: Note[] };
export type Project = Omit<Summary, "stages"> & {
  film_wait?: { subjects: string[]; searches: number } | null;
  todo: (Note & { scene?: string; step?: boolean; act?: string })[]; wrong: { list: Wrong[]; settled: Wrong[]; closed: MyNote[] }; checks: Record<string, { name: string; level: Level; detail: string; step?: string }[]>; stages: Stage[]; voiceReady: boolean; online?: Record<string, Up>; left: ToDo[]; steps?: Step[]; next?: NextStep | null; looks?: { all: number; look: number; draft: number; redo: number }; locks?: Record<string, { open: boolean; why: string; state: string }>;
  side: { id: string; name: string; parent: string; state: string; needed: number; spent: number; failedSteps: number; last: Last }[];
  spent: { total: number; since: string | null; notCounted: string[] }; film: { seconds: number; fps: number; frames: number; chapters: { id: string; title: string; start: number; seconds: number; shots: number; final: number; draft: number; look: string[]; unfinished3d: string[]; preview: string | null }[] } | null;
  video: { file: string; at: string; mb: number; old: boolean } | null; shots: ShotInfo[]; scenes: { id: string; level: Level; source: string; notes: Note[]; onScreen: boolean }[]; thumbs: Record<string, string>;
  mix: { target: Record<string, number> | null; preset: string | null; now: Record<string, number> | null; kinds: Record<string, string> }; pack: { written: boolean; built: boolean; stale: boolean };
  shorts: { id: string; title: string; voice: "real" | "old" | "test" | "none"; seconds?: number; stale: boolean; file: string | null }[]; runs: Run[];
};
export type Fact = { id: string; claim: string; evidence: string; source_ids: string[]; when: string; confidence: string; disputed: boolean; note: string };
export type Line = { id: string; chapter: string | null; chapter_title?: string; text: string; fact_ids: string[]; notes: (Note & { scene?: string; instead?: string; sources?: Source[] })[]; right: Settled[]; recorded: boolean; takes?: { n: number; at: string; url: string }[]; at: [number, number] | null; check?: Standing };
// Whether these very words were fact-checked, and whether their source was opened for it (tools/lib/checked.mjs).
export type Standing = { state: "ok" | "bad" | "unchecked" | "old"; why: string; verdict: string | null; source: boolean; at: string | null; was?: string };
// What the script agent did, step by step (tools/lib/agent.mjs).
export type LineEvent = { step: string; kind: "text" | "stopped" | "passed"; title?: string; text?: string; verdict?: string; why?: string; source?: boolean; at?: string | null };
export type AgentLine = { id: string; chapter: string; text: string; fact_ids: string[]; caught: number; hand: boolean; events: LineEvent[] };
export type AgentFact = Fact & { quote?: { state: "there" | "not" | "shut" | "unread"; missing: string[]; at?: string }; from: "research" | "gaps" | "story" | "you"; used: string[] };
type Gap = { what: string; why: string; line: string; state: string; fix: string; dealt?: boolean }; type Tally = { verdict: string; n: number }[];
export type Idea3D = { key: string; title: string; shows: string; why: string; evidence?: string; known: string; guessed: string; reuse: string; fact_ids: string[]; line_id: string; shot: string | null; now: string | null; set: string | null; state: "open" | "wanted" | "no" };
export type Agent = { early: boolean; question: string | null; answer: string | null; steps: { id: string; group: string; name: string; does: string; state: "done" | "part" | "skipped" | "todo"; look: boolean; result: string }[]; lines: AgentLine[]; cut: { id: string; chapter: string; text: string; step: string }[];
  research: string; sources: { id: string; title: string; url: string; publisher: string; kind: string; facts: number }[]; facts: AgentFact[]; open: string[]; outline: { chapters: { id: string; title: string; purpose: string; beats: string[]; words: number; ends_with: string }[]; plants: { what: string }[]; questions: { question: string }[]; redone: boolean } | null; gaps: { asked: { chapter: string; question: string }[]; found: number };
  verdicts: Tally; atSource: number; story: { answered: string | null; understood: string; first: Gap[]; left: Gap[]; aside: Gap[] } | null; again?: { chapter: string; title: string; kept: "first" | "second"; rows: { kind: string; aim: number; first: number; second: number }[] }[]; shots: { planned: number; now: number; kinds: { visual: string; n: number }[]; hand: number }; continuity: { level: Level; text: string; dealt: boolean }[];
  film: { found: { id: string; subject: string; kind: "event" | "period"; label: string; what: string; quote: string; title: string; source: string; licence: string; page: string; hand: boolean; minutes: number | null; shots: string[] }[]; left: { subject: string; title: string; year: number | null; page: string; why: string }[]; none: { subject: string; why: string }[]; skipped: string; sources: string[]; waiting?: { query: string; source: string; subject: string }[]; paused?: boolean; late?: number; lost: number; listed?: number } | null;
  board: { pinned: { shot: string; why: string }[]; sets: { shot: string; set: string; date: string }[]; film: { shot: string; query: string }[]; behind: number } | null; aim: { rows: { kind: string; name: string; target: number | null; before: number; after: number; now: number | null }[]; changes: { scene_id: string; shot: string | null; from: string; to: string; why: string }[]; left: { kind: string; name: string; target: number; now: number; why: string }[] } | null; ideas: Idea3D[];
  screen: { items: number; verdicts: Tally; fixes: { at: string; was: string; now: string; issue: string }[] } | null; titles: { text: string; why: string }[]; search: string | null } | null;
export type Source = { title: string; publisher: string; url: string; date: string; unseen?: boolean };
export type News = { at: string; days: number; fresh: boolean; summary: string; changed: number; unclear: number; edited: string[]; items: { id: string; text: string; says: string; status: "holds" | "changed" | "unclear"; now: string; sources: Source[]; rewrite: string; said?: { why: string; url: string; at: string } }[] } | null;
export type Link = "direct" | "cause" | "parallel" | "none";
export type Idea = { id: string; found: string; status: "new" | "saved" | "dismissed" | "made"; film?: string; title: string; topic: string; angle: string; brief: string; why: string; minutes: number;
  current: { what: string; date: string; sources: Source[] }; history: { what: string; when: string; sources: Source[] }; link: { kind: Link; why: string; quote: string; sources: Source[] };
  stays: { for: "months" | "weeks" | "days"; why: string }; make: { sources: string; pictures: string; maps: string }; risks: string[]; notes: string[] };
export type Rival = { id: string; title: string; channel: string; published: string; views: number | null; subscribers: number | null; minutes: number; read: string };
export type IdeaSettings = { searches: string[]; channels: string[] };
export type IdeasData = { ideas: Idea[]; searches: { id: string; at: string; kind: "news" | "history"; about: string; verdict: string; usd: number; found: string[] }[]; rivals: Record<string, Rival[]>; settings: IdeaSettings; setup: Setup; films: string[] };
export type Trend = { id: string; title: string; channel: string; published: string; views: number | null; minutes: number; picture: string | null };
export type Trending = { read: { at: string; fresh: boolean; missing: string[]; groups: { id: string; name: string; videos: Trend[] }[] } | null; calls: number; settings: IdeaSettings; setup: { youtube: boolean; claude: boolean } };
export type ScriptData = { news: News; lines: Line[]; facts: Fact[]; sources: { id: string; title: string; url: string; publisher: string }[]; voice: "real" | "test" | null; audio: string | null; sceneLines: Record<string, string> } | null;
export type Scene3D = { set: string; lon?: number | null; lat?: number | null; radius?: number; year?: number | null; glow?: boolean; flag?: string; view?: string; people?: boolean; crowd?: string; time?: string; style?: string; ship?: string; ships?: number; shot?: string; paper?: string; date?: string; place?: string; figure?: string; lines?: string[] };
export type Box = [number, number, number, number];
export type Mark = { boxes: Box[]; say: string };
export type PageWord = { text: string; box: Box };
export type PageWords = { file: string; width: number; height: number; lines: PageWord[][]; marks: Mark[] };
export type Scene = { id: string; line_id: string; starts_at: string; visual: string; description: string; on_screen_text: string[]; backdrop?: string; scene3d?: Scene3D; asset_needed?: string; visuals: string[]; right: Settled[]; asset: { images?: string[]; video?: string; credit?: string } | null; film?: { src: string; start: number } | null; marks?: Mark[] };
export type Board = { scenes: Scene[]; lines: Record<string, string>; pictures: { id: string; file: string; credit: string }[]; assetsAt: number; sets: Record<string, { views: Record<string, string>; options: Record<string, string[]>; page: boolean; where: boolean }> } | null;
export type Found = { title: string; filed?: string; by_hand?: boolean; naid?: number; source: string; page?: string; thumb?: string; licence?: string; by?: string; date?: string | number; mb?: number | null; seconds?: number };
export type Wait = { waiting?: boolean; listed?: boolean; scene: string; line: string; wanted: string; pick: number | null; found: Found[] };
export type Approvals = { pictures: Wait[]; film: Wait[]; posts: { scene: string; line: string; url: string; quote: string }[]; maps: { tiles: number; mb: number; cities: string[] } };
// What the editor found in a finished file, and whether Publish is open for it (tools/lib/editor.mjs).
export type Finding = { id: string; by: "measured" | "eye"; level: "must" | "should" | "could"; kind: string; shot: string | null; at: number; frame: number; text: string; fix: string; said: { why: string; at: string } | null; note: string | null; fate?: "open" | "waiting" | "changed" | "closed" | "in" | "same" | null };
export type Edited = { what: string; state: "none" | "new" | "open" | "clear"; open: boolean; why: string; file?: string; at?: string | null; usd?: number | null; measured?: string | null; before?: boolean; behind?: boolean; verdict?: string; opening?: string; ending?: string; findings: Finding[]; earlier?: Finding[]; waiting?: number; must: number; should: number };
export type Work = { report: Edited; measures: { id: string; name: string; how: string; found: number }[]; shots: { id: string; at: number; seconds: number; visual: string; said: string; shows: string; fits: "yes" | "partly" | "no" | null; now: boolean }[]; ruled: { shot: string; kind: string; text: string; was: string; before: boolean; keep: boolean; level: string | null; why: string }[]; kept: boolean };
// What was sent to Claude and what came back (tools/lib/requests.mjs). `sent` is false for one that was only rebuilt.
export type Asked = { run: string; id: string; stage: string; step: string; at: string; from: string; model: string; effort: string; sent: boolean; pictures: number; chars: number; ms?: number; usd?: number; error?: string };
export type AskedWhole = Asked & { system: string; question: { text?: string; picture?: string; gone?: boolean }[]; tools: string[]; form: unknown; answer?: string; searches?: ToolCall[] };
// One tool Claude used, and what came back (tools/lib/calls.mjs). An old request has only the tool and what was asked.
export type ToolCall = { n?: number; tool: string; what: string; by?: number; state?: "ok" | "failed" | "none"; error?: string; title?: string; words?: number | null; cut?: boolean; start?: string; found?: { title: string; url: string }[]; code?: string; out?: string; err?: string; hidden?: boolean };
export type SourceState = { id: string; url: string; state: "opened" | "failed" | "asked" | "never"; call?: number };
export type EvalPart = { part: string; time: number; ms: number; usd: number; calls: ToolCall[]; count: { pages: number; searches: number; code: number }; habits: { level: Level; text: string; cases: string[] }[]; cases: Record<string, SourceState[]> };
// The evals (tools/lib/evals.mjs): cases with a known right answer, and what the checker made of them in each run.
export type Share = { k: number; n: number };
export type EvalCase = { id: string; line: string; expect: "flag" | "clean"; kind?: string; text: string; was?: string; wrong?: string; from?: string; sheet?: Record<string, unknown>; part: string; moment: string };
export type EvalRun = { id: string; at: string; part: string; model: string; instructions: string; context: boolean; usd: number; times: number; score: { caught: Share; alarms: Share; fixed: Share; opened: Share; left: number; kinds: Record<string, Share>; shaky: string[] }; likely: Record<"caught" | "alarms" | "fixed" | "opened", [number, number]>;
  answers: Record<string, { verdict: string; opened?: boolean; flagged: boolean; right: boolean; fixed: boolean | null; issue: string; fix: string }[]>; against: { at: string; instructions: string; sameContext: boolean; shared: number; better: string[]; worse: string[]; p: number; chance: boolean } | null };
export type EvalSet = { name: string; about: string; aside: boolean; film: string; context?: boolean; broken: string; batches: { id: string; moment: string; lines: number }[]; cases: EvalCase[]; runs: EvalRun[] };
export type EvalsData = { sets: EvalSet[]; words: Record<string, string>; now: { instructions: string; words: string }; kinds: string[]; films: string[] };
// The upload, done by hand in YouTube Studio: the steps you ticked, and what is there (tools/lib/published.mjs).
export type Up = { id: string; url: string; day: string; at: string; title: string; file: string | null; newer: boolean };
// How what is up is watched, from the files YouTube Studio gives (tools/lib/results.mjs). A number it did not give is null, not 0.
export type Numbers = { at: string; from: string | null; to: string | null; views: number | null; impressions: number | null; clicks: number | null; seconds: number | null; percent: number | null; hours: number | null; subscribers: number | null };
export type Heard = { id: string; text: string; start: number; end: number; from: number; to: number };
export type Curve = { at: string; from: string | null; to: string | null; points: [number, number][]; seconds: number; moved: boolean; hook: number; marks: { name: "hook" | "half" | "end"; t: number; watching: number }[]; one: number | null; lines: Heard[]; left: { id: string; by: number }[]; back: { id: string; by: number }[]; known: Record<string, string[]> };
export type Watched = { what: string; id: string; url: string; title: string; day: string; numbers: Numbers | null; curve: Curve | null };
export type UploadStep = { id: string; state: "open" | "done" | "changed"; at: string | null };
// The main search phrase: where each title says it (characters from its start, -1 if not), and what your own lists know of it.
export type SearchNow = { phrase: string | null; why: string; mine: boolean; seen: string | null; titles: number[]; hook: boolean; ideas: { q: string; how: string }[] };
export type Publish = { search?: SearchNow | null; upload?: { up: Up | null; title: string; file: string; steps: UploadStep[]; voice: boolean; scenes: boolean }; editor?: Record<string, Edited>; news: News; words: { titles: { text: string; why: string }[]; thumbnails: { id: string; why?: string }[]; tags: string[]; hashtags: string[]; pinned_comment?: string; description?: { hook: string; body: string[] } } | null; description: string | null; sources: string | null; built: number | null; thumbnails: string[]; subtitles: boolean;
  shorts: { id: string; title: string; why?: string; lines: { id: string; text: string }[]; post: string; at: number | null; elsewhere: boolean; preview: boolean }[] };
// Where a Short stands, and the one thing to do next (tools/lib/shorts-now.mjs).
export type ShortMethod = { id: string; name: string; about: string; most: number; usual: string };
export type Short = { id: string; title: string; why: string; caption: string; hashtags: string[]; lines: { id: string; text: string; fact_ids: string[] }[]; scenes: { n: number; line: string; id: string; visual: string; words: string[]; starts_at: string }[]; problems: { level: Level; text: string }[]; notes: number;
  voice: "real" | "test" | "old" | "none"; seconds: number; guessed: boolean; yes: string; at: number | null; elsewhere: boolean; fresh: boolean; preview: boolean; steps: { id: string; name: string; level: "ok" | "warn" | "fail" | "idle"; text: string }[]; next: "fix" | "try" | "record" | "render" | "check" | "answer" | "ready"; post: string; editor: Edited; up?: Up | null; file: string;
  thumb?: { lines: string[]; accent: number; shot: string; person: string; stand: "left" | "right"; pins: string[]; at: number | null; old: boolean; shots: string[]; photos: string[]; places: Record<string, string[]> } };   // its upright thumbnail; the shots with a picture for one, those that are photos, and the places on each map
export type ShortsData = { title: string; titles: string[]; chosen: boolean; methods: ShortMethod[]; words: boolean; ready: boolean; shorts: Short[] };
export type Job = { id: string; project: string; action: string; label: string; params: Record<string, unknown>; state: "queued" | "running" | "done" | "failed" | "stopped"; approved: { usd: number | null; mb: number | null; about: boolean } | null; queuedAt: string; startedAt?: string; endedAt?: string; progress: { done: number; of: number } | null; error?: string; by?: "claude" | "terminal"; cost?: number }; // `by`: who started it, when that was not the Studio
export type Quote = { stop?: string; first?: string; free?: boolean; token?: string; heading?: string; yes?: string; usd?: number; mb?: number; about?: boolean; pays?: string; detail?: string; off?: { kind: string; name: string; target: number; now: number; why: string }[]; items?: { scene?: string; title: string; from?: string; licence?: string; mb?: number | null; usd?: number }[] };
export type Edit = { n: number; t: string; kind: "line" | "scene" | "short"; id: string; undoes?: number; before: any; after: any };

// Opened from a phone, and not on the Mac itself.
export const onPhone = !["localhost", "127.0.0.1"].includes(location.hostname);
export type Way = { url: string; qr: string[] | null } | null;
export type Phones = { here: "phone"; name: string; paid: boolean } | { here: "mac"; on: boolean; listening: boolean; problem: string | null; code: { value: string; until: number } | null; ways: { name: Way; number: Way; tail: Way }; phones: { id: string; name: string; at: number; seen: number; paid: boolean }[] };
export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }
export async function api<T>(url: string, method = "GET", data?: unknown): Promise<T> {
  const raw = data instanceof Blob;
  const r = await fetch(`/api${url}`, { method, headers: { ...(method === "GET" ? {} : { "x-studio": "1" }), ...(raw ? { "content-type": data.type } : data !== undefined ? { "content-type": "application/json" } : {}) }, body: raw ? data : data !== undefined ? JSON.stringify(data) : undefined })
    .catch(() => { throw new ApiError(onPhone ? "The Mac is not answering. Is it awake, and on the same Wi-Fi?" : "The Studio is not answering. Is it still running in the terminal?", 0); });
  if (r.status === 401 && onPhone) location.replace("/pair"); // taken off the list on the Mac
  const body = await r.json().catch(() => null), gone = r.status === 404 && body?.error === "Not found"; // a button this older program has never heard of
  if (gone || r.headers.get("x-studio-outdated")) setOutdated();
  if (gone) throw new ApiError("The Studio was updated while it was open. Restart it to use this: press Ctrl-C in its terminal, then run npm run studio.", 404);
  if (!r.ok) throw new ApiError(body?.error ?? "Something went wrong", r.status);
  return body as T;
}
let outdated = false; const outWatch = new Set<() => void>();
const setOutdated = () => { if (!outdated) { outdated = true; outWatch.forEach((w) => w()); } };
export const useOutdated = () => useSyncExternalStore((w) => { outWatch.add(w); return () => outWatch.delete(w); }, () => outdated);
export const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false } } });
const q = <T,>(key: unknown[], url: string, on = true) => useQuery<T, ApiError>({ queryKey: key, queryFn: () => api<T>(url), enabled: on });
export const usePhones = () => q<Phones>(["phone"], "/phone");
export const useProjects = () => q<{ projects: Summary[]; setup: Setup; missing?: string[] }>(["projects"], "/projects");
export const useNexts = () => q<Record<string, { title: string; state: Step["state"] } | null>>(["projects", "next"], "/next");
export const IDEAS = "_ideas"; // where the ideas are kept, beside the films
export const EVALS = "_evals"; // and the evals
export const useEvals = () => q<EvalsData>(["p", EVALS, "evals"], "/evals");
export const useEvalCalls = (run: string) => q<{ whole: boolean; parts: EvalPart[] } | null>(["p", EVALS, "evalcalls", run], `/evals/calls/${run}`);
export const useEvalLines = (film: string) => q<{ id: string; text: string }[]>(["p", film, "evallines"], `/evals/lines/${film}`, !!film);
export const useIdeas = () => q<IdeasData>(["p", IDEAS, "ideas"], "/ideas");
export type Search = { q: string; value: string };
export type Searches = { id: string; about: string; rising?: { at: string; rows: Search[] }; top?: { at: string; rows: Search[] } };
export const useRising = () => q<{ lists: Searches[] }>(["p", IDEAS, "rising"], "/rising");
export const useTrending = (period: string) => q<Trending>(["p", IDEAS, "trending", period], `/trending/${period}`);
// The page can be newer than the program that answers it, until that is restarted: it may not know about notes yet.
const whole = (x: Project): Project => ({ ...x, wrong: x.wrong ?? { list: [], settled: [], closed: [] }, left: x.left ?? [] });
export const useProject = (p: string) => useQuery<Project, ApiError>({ queryKey: ["p", p, "state"], queryFn: () => api<Project>(`/projects/${p}`), select: whole });
export const useScript = (p: string) => q<ScriptData>(["p", p, "script"], `/projects/${p}/script`);
export const useAgent = (p: string) => q<Agent>(["p", p, "agent"], `/projects/${p}/agent`);
export const useBoard = (p: string) => q<Board>(["p", p, "board"], `/projects/${p}/board`);
type Left = { shots: number; items: number; usd: number };
export type Checks = { round: { needs: ("lines" | "screen" | "news" | "editor")[]; late: boolean; off: boolean }; lines: { bad: number; unchecked: number; source: number; unread: number } | null; screen: { at: string | null; left: Left; all: Left } | null; news: { at: string | null; fresh: boolean; edited: number; low: number; high: number } | null; story: { at: string | null; changed: boolean; gaps: number; low: number; high: number } | null };
export const useLooks = (p: string) => q<{ best: { film: string; shot: string; url: string } | null; shots: Look3D[] }>(["p", p, "looks"], `/projects/${p}/looks`);
export const useChecks = (p: string, on: boolean) => q<Checks>(["p", p, "checks"], `/projects/${p}/checks`, on);
export const useEditor = (p: string) => q<{ film: Work; others: Record<string, Work> }>(["p", p, "editor"], `/projects/${p}/editor`);
export const useRequests = (p: string) => q<{ sent: Asked[]; now: Asked[]; nowAt: string | null }>(["p", p, "requests"], `/projects/${p}/requests`);
export const useRequest = (p: string, run: string, id: string, on: boolean) => useQuery<AskedWhole, ApiError>({ queryKey: ["request", p, run, id], queryFn: () => api<AskedWhole>(`/projects/${p}/requests/${run}/${id}`), enabled: on, gcTime: 60_000 });
export const usePageWords = (p: string, scene: string) => useQuery<PageWords, ApiError>({ queryKey: ["p", p, "page", scene], queryFn: () => api<PageWords>(`/projects/${p}/scenes/${scene}/page`), gcTime: 0, refetchOnMount: "always" });
// What the US National Archives say of the records on Downloads. Not kept once the page is closed: their terms ask for that.
export type Records = { records: Record<string, { title: string; date: string | null; about: string; mb: number | null; thumb: string | null }> };
export const useRecords = (p: string, on: boolean) => useQuery<Records, ApiError>({ queryKey: ["records", p], queryFn: () => api<Records>(`/projects/${p}/archives`), enabled: on, gcTime: 0, staleTime: Infinity, retry: false });
export const useApprovals = (p: string) => q<Approvals>(["p", p, "approvals"], `/projects/${p}/approvals`);
export const usePublish = (p: string) => q<Publish>(["p", p, "publish"], `/projects/${p}/publish`);
export const useResults = (p: string) => q<{ videos: Watched[] }>(["p", p, "results"], `/projects/${p}/results`);
export const useShorts = (p: string) => q<ShortsData>(["p", p, "shorts"], `/projects/${p}/shorts`);
export const useEdits = (p: string, on: boolean) => q<Edit[]>(["p", p, "history"], `/projects/${p}/history`, on);
const named = (j: Job): Job => (j.by ? { ...j, label: tool(j.label) } : j);
export const useJobs = () => useQuery<Job[], ApiError>({ queryKey: ["jobs"], queryFn: async () => (await api<Job[]>("/jobs")).map(named) });
export const usePast = (p: string) => q<{ runs: Run[]; spent: number }>(["p", p, "past"], `/past/${p}`);
export const refresh = (p: string) => Promise.all([qc.invalidateQueries({ queryKey: ["p", p] }), qc.invalidateQueries({ queryKey: ["projects"] })]);

// ---------------------------------------------------------------- live updates
type LogPart = { id: string; from: number; end: number; text: string };
const logs = new Set<(l: LogPart) => void>(); let online = true; const watchers = new Set<() => void>();
const setOnline = (v: boolean) => { if (v !== online) { online = v; watchers.forEach((w) => w()); } };
export const onLog = (fn: (l: LogPart) => void) => { logs.add(fn); return () => { logs.delete(fn); }; };
export const useOnline = () => useSyncExternalStore((w) => { watchers.add(w); return () => watchers.delete(w); }, () => online);
export const onJobEnd = new Set<(j: Job) => void>();
export function useLive() {
  useEffect(() => {
    const es = new EventSource("/api/events"); let first = true;
    es.onopen = () => { setOnline(true); if (!first) void qc.invalidateQueries(); first = false; }; // after a break, everything may have moved
    es.onerror = () => setOnline(false);
    es.addEventListener("job", (e) => {
      const j = named(JSON.parse((e as MessageEvent).data) as Job), was = qc.getQueryData<Job[]>(["jobs"])?.find((x) => x.id === j.id);
      qc.setQueryData<Job[]>(["jobs"], (l) => (l ? (l.some((x) => x.id === j.id) ? l.map((x) => (x.id === j.id ? j : x)) : [j, ...l]) : l));
      if (j.endedAt && !was?.endedAt) onJobEnd.forEach((f) => f(j));
    });
    es.addEventListener("log", (e) => { const l = JSON.parse((e as MessageEvent).data); logs.forEach((f) => f(l)); });
    es.addEventListener("phone", () => void qc.invalidateQueries({ queryKey: ["phone"] }));
    es.addEventListener("changed", (e) => void refresh(JSON.parse((e as MessageEvent).data).project));
    return () => es.close();
  }, []);
}
// Your notes on the film (not its Shorts) that are not closed.
// What to work on now. The rest is about a video that is on YouTube already, and kept for another upload of it.
export const openNow = (p: Project) => p.wrong.list.filter((x) => !x.later);
export const notesOf = (p: Project, on: (n: MyNote) => boolean) => p.wrong.list.flatMap((x) => (x.note?.what === "film" && on(x.note) ? [x.note] : []));
