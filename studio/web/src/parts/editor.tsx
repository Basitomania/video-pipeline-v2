import { useState } from "react";
import { Link } from "wouter";
import { Check, Eye, Flag, LoaderCircle, Lock, LockOpen, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, refresh, type Edited, type Finding } from "@/lib/api";
import { ago, clock, many, money } from "@/lib/format";
import { State } from "@/parts/bits";
import { RunButton } from "@/parts/run";

// The editor's check of the finished film or a Short, and your answers to it. Publish is locked until it is clear.
const LEVEL = { must: ["fail", "Has to be fixed"], should: ["warn", "Needs your answer"], could: ["idle", "Suggestion"] } as const;
// What became of a point since this video was rendered. A fix is in the plan first, and in the video only after the next render.
const FATE: Partial<Record<NonNullable<Finding["fate"]>, string>> = { waiting: "Fixed, not in this video yet", changed: "Changed, not in this video yet" };

function One({ slug, what, x }: { slug: string; what: string; x: Finding }) {
  const [open, setOpen] = useState(false), [why, setWhy] = useState(""), [busy, setBusy] = useState(false), id = `stays-${what}-${x.id}`;
  const tell = async (body: object, done: string) => { if (busy) return; setBusy(true); try { await api(`/projects/${slug}/editor/${what}/${x.id}`, "POST", body); await refresh(slug); toast.success(done); setOpen(false); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const play = what === "draft" ? "film" : what;
  return <li className="py-4"><div className="flex flex-wrap items-center gap-x-3 gap-y-1">{x.said ? <State level="ok">Stays as it is</State> : FATE[x.fate!] ? <State level="idle" className="text-foreground">{FATE[x.fate!]}</State> : <State level={LEVEL[x.level][0]}>{LEVEL[x.level][1]}</State>}<span className="text-[13px] text-muted-foreground">{[x.shot, x.shot && clock(x.at), x.by === "measured" ? "measured" : "seen by Claude"].filter(Boolean).join(" · ")}</span></div>
    <p className="mt-1.5 max-w-[72ch] break-words">{x.text}</p>{x.said ? <p className="mt-0.5 max-w-[72ch] text-[13px] break-words text-muted-foreground">You: {x.said.why} · {ago(x.said.at)}</p> : x.fix && <p className="mt-0.5 max-w-[72ch] break-words text-muted-foreground">{x.fix}</p>}
    {x.fate === "closed" && <p className="mt-1.5 max-w-[72ch] text-[13px] text-warn">You closed {x.note}, but this shot is still the same.{x.level !== "must" && " If it is right as it is, press “It stays”."}</p>}
    {open ? <form className="mt-2.5 max-w-[60ch]" onSubmit={(e) => { e.preventDefault(); if (why.trim().length > 2) void tell({ do: "stays", why }, "It stays as it is"); }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } }}>
      <label htmlFor={id} className="text-[13px] text-muted-foreground">Why does it stay?</label><Input id={id} autoFocus value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} placeholder="The portrait is on purpose: he is the one speaking" className="mt-1" />
      <div className="mt-2 flex gap-2"><Button type="submit" size="xs" disabled={busy || why.trim().length < 3}>{busy && <LoaderCircle className="animate-spin" />}Save</Button><Button type="button" variant="ghost" size="xs" onClick={() => setOpen(false)}>Cancel</Button></div></form>
    : <div className="mt-2.5 flex flex-wrap items-center gap-2">{x.shot && <Button asChild variant="outline" size="xs"><Link href={`/film/${slug}/preview?play=${play}&frame=${x.frame}`}><Eye />See it</Link></Button>}
      {x.said ? <Button variant="ghost" size="xs" disabled={busy} onClick={() => void tell({ do: "back" }, "The point is open again")}><Undo2 />Take that back</Button> : <>
        {x.note ? <Button asChild variant="ghost" size="xs"><Link href={`/film/${slug}/corrections`}><Flag />On Corrections as {x.note}{x.fate === "open" && ", not fixed yet"}</Link></Button> : <Button variant="outline" size="xs" disabled={busy} onClick={() => void tell({ do: "correct" }, "Added to Corrections")}><Flag />Make it a correction</Button>}
        {x.level !== "must" && !FATE[x.fate!] && <Button variant="ghost" size="xs" onClick={() => setOpen(true)}><Check />It stays</Button>}</>}</div>}</li>;
}

export function EditorCheck({ slug, e, draft, small }: { slug: string; e: Edited; draft?: Edited; small?: boolean }) {
  const [all, setAll] = useState(false), open = e.findings.filter((x) => !x.said), shown = all ? e.findings : open.filter((x) => x.level !== "could" || x.fate === "open" || FATE[x.fate!]), late = e.waiting ?? 0, every = late > 0 && late === e.must + e.should, before = e.earlier ?? [], hidden = e.findings.length - shown.length, what = e.what, I = e.open ? LockOpen : Lock;
  const title = e.open ? (what === "film" ? "Ready to publish" : `${what} is ready to publish`) : what === "draft" ? "The draft" : every ? "Locked until the changes are in the video" : e.state === "open" ? "Locked until these are dealt with" : "Locked until the editor’s check is done";
  const text = e.state === "clear" ? (what === "draft" ? "Nothing is left to answer. The finished film is checked again before Publish opens." : "The editor looked at this file, and nothing is left to fix or answer.") : `${e.why}.${e.state === "new" && what !== "draft" ? " It looks at every shot beside what is said over it, and measures flashes and stray sounds." : late ? " This video still shows the old version. Render it again, and the editor then looks at what changed." : ""}`;
  return <section aria-label={what === "film" ? "The editor’s check" : `The editor’s check of ${what}`} className={small ? "mt-4 rounded-lg bg-card p-4" : "rounded-lg bg-card px-5 py-4"}>
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1 basis-80"><h2 className="flex items-center gap-2"><I className={e.open ? "size-4 text-ok" : "size-4 text-muted-foreground"} />{title}</h2><p className="mt-0.5 max-w-[72ch] text-muted-foreground">{text}</p>
      {e.at && <p className="mt-0.5 text-[13px] text-muted-foreground">Checked {ago(e.at)}{e.usd ? `, ${money(e.usd)}` : ""}</p>}</div>
      <div className="flex flex-wrap gap-2">{what === "film" && e.behind && <RunButton project={slug} action="render" size="sm">Render the changes</RunButton>}{e.state === "new" && !e.measured && <RunButton project={slug} action="measure-edit" params={{ what }} variant="ghost" size="sm">Only the free checks</RunButton>}
        <RunButton project={slug} action="check-edit" params={e.state === "new" ? { what } : { what, again: true }} variant={e.state === "new" ? "default" : "ghost"} size="sm" disabled={e.behind}>{e.state === "new" ? "Have the editor check it" : "Look at everything again"}</RunButton></div></div>
    {e.behind && !late && <p className="mt-2 text-[13px] text-warn">{what === "film" || what === "draft" ? "The film" : what} changed since this render. Render the changes first.</p>}
    {e.verdict && <div className="mt-3 max-w-[76ch] space-y-1"><p>{e.verdict}</p>{e.opening && <p className="text-muted-foreground"><span className="text-foreground">Opening:</span> {e.opening}</p>}{e.ending && <p className="text-muted-foreground"><span className="text-foreground">Ending:</span> {e.ending}</p>}</div>}
    {shown.length > 0 && <ul className="mt-3 divide-y border-t">{shown.map((x) => <One key={x.id} slug={slug} what={what} x={x} />)}</ul>}
    {before.length > 0 && <div className="mt-3 border-t pt-3"><h3 className="font-medium">What it found in the video before this one</h3><ul className="mt-2 space-y-2.5">{before.map((x) => <li key={x.id}><div className="flex flex-wrap items-center gap-x-3"><State level={x.fate === "in" ? "ok" : x.fate === "same" ? "warn" : "idle"}>{x.fate === "in" ? "Changed in this video" : x.fate === "same" ? "Still the same in this video" : "For the editor to see"}</State><span className="text-[13px] text-muted-foreground">{[x.shot, x.note].filter(Boolean).join(" · ")}</span></div><p className="mt-0.5 max-w-[72ch] text-[13px] break-words text-muted-foreground">{x.text}</p></li>)}</ul></div>}
    {(hidden > 0 || all) && <Button variant="ghost" size="xs" className="mt-2 h-auto min-h-6 py-1 text-left whitespace-normal text-muted-foreground max-md:h-auto max-md:min-h-8" onClick={() => setAll(!all)}>{all ? "Show only what is left" : `Show ${many(hidden, "more", "more")}: suggestions and what you answered`}</Button>}
    {draft && draft.state !== "none" && e.state !== "clear" && <p className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3 text-[13px] text-muted-foreground"><span>Not rendered in full yet? The editor can look at the last draft first.</span><RunButton project={slug} action="check-edit" params={{ what: "draft" }} variant="outline" size="xs" disabled={draft.behind}>{draft.state === "new" ? "Check the draft" : "Check the draft again"}</RunButton></p>}
  </section>;
}
