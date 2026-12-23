export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const took = (ms?: number | null) => (ms == null ? "" : ms < 1000 ? "under 1 s" : ms < 90_000 ? `${Math.round(ms / 1000)} s` : ms < 5_400_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 3_600_000).toFixed(1)} h`);
export const ago = (t: string | number) => { const m = (Date.now() - new Date(t).getTime()) / 60_000; return m < 1 ? "just now" : m < 60 ? `${Math.round(m)} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
export const money = (n: number) => (n > 0 && n < 0.01 ? "under $0.01" : `$${n.toFixed(2)}`);
export const size = (mb: number) => (mb < 1 ? `${Math.max(1, Math.round(mb * 1000))} KB` : `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`);
export const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : more}`;
const KIND: Record<string, string> = { archive_photo: "Photo", archive_footage: "Film", footage: "Film", document: "Document", data_card: "Number card", quote_card: "Quote", timeline: "Timeline", title_card: "Title card", map: "Map", city: "City in 3D", board: "Evidence board", scene3d: "3D scene", org_chart: "Org chart", chapter_card: "Chapter card" };
export const kind = (v: string) => KIND[v] ?? v;
const TOOL: Record<string, string> = { "script-agent": "Script agent", "shorts-script": "Shorts script", search: "Picture search", "search-download": "Picture download", footage: "Film search", "film-again": "Film search again", "footage-download": "Film download", social: "Post capture", "social-list": "Post list", city: "City maps", voice: "Narration", "voice-mock": "Test voice", plan: "Preview update", remotion: "Film render", preview: "Shot render", draft: "Draft render", render3d: "3D render", "render3d-draft": "3D draft", package: "Upload package", onscreen: "On-screen check", news: "News check", ideas: "Idea search", editor: "Editor's check", lines: "Line check", story: "Story check", "eval-fact-check": "Fact-checker eval" };
export const tool = (t: string) => TOOL[t] ?? t;
// Who started a run that was not started here.
export const starter = (by?: "claude" | "terminal") => (by === "claude" ? "by Claude" : by ? "in a terminal" : "");
export const place = (project: string) => (project === "_ideas" ? { name: "Ideas", to: "/ideas" } : project === "_evals" ? { name: "Evals", to: "/evals" } : { name: project, to: `/film/${project}` });
export const count = (n: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
export const slugify = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").split("-").slice(0, 5).join("-").slice(0, 48);
const words = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const nice = (s: string) => words(s.replace(/[_-]/g, " "));
// The status tool writes for the terminal; its commands are buttons here.
export const plain = (s: string) => s.replace(/(\. Re-run|: (see them with|review[^,]*, then)|\s*Re-run)?:?\s*(node )?(tools\/)?[\w/-]+\.mjs.*$/s, "").replace(/[:,.\s]+$/, "");
