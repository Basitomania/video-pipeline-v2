import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { AlertTriangle, Check, Info, Undo2, X } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, openNow, refresh, type MyNote, type Project, type Wrong } from "@/lib/api";
import { ago, many, plain } from "@/lib/format";
import { Empty, Page, Tab } from "@/parts/bits";
import { NoteCard } from "@/parts/notes";
import { CheckNow } from "@/parts/checks";
import { ScreenNote } from "@/parts/right";
import { RunButton } from "@/parts/run";
import { StillTrue } from "@/parts/still";

// C2-L17 and C2-S4 lead to the line or the shot.
export const Linked = ({ slug, children }: { slug: string; children: string }): ReactNode => children.split(/\b(C\d+-[LS]\d+[a-z]?)\b/).map((t, i) => i % 2 ? <Link key={i} href={`/film/${slug}/${t.includes("-L") ? "script" : "storyboard"}/${t}`} className="underline underline-offset-2 hover:text-foreground">{t}</Link> : t);
const settle = async (slug: string, text: string, back = false) => { try { await api(`/projects/${slug}/settle`, "POST", { text, back }); await refresh(slug); toast.success(back ? "Back on the list" : "Dealt with"); } catch (e) { toast.error((e as Error).message); } };
const ACT: Record<string, string> = { "check-screen": "See what it costs", "check-news": "See what it costs", "check-lines": "See what it costs" };

// Something a check found. What can be mistaken has "This is right", a line about today "Still true"; what only you can judge has "Dealt with".
export function Found({ slug, x }: { slug: string; x: Wrong }) {
  const [open, setOpen] = useState(false);
  if (x.path) return <ScreenNote slug={slug} scene={(x.line ?? x.scene)!} path={x.path} level={x.level} says={x.text} line={!!x.line} shot />;
  const I = x.level === "fail" ? X : x.level === "warn" ? AlertTriangle : Info, to = x.line ? `script/${x.line}` : x.scene && `storyboard/${x.scene}`;
  return (
    <div className="flex gap-2 text-[13px] leading-snug"><I aria-label={x.level === "fail" ? "To fix" : "To check"} className={cn("mt-0.5 size-3.5 shrink-0", x.level === "fail" ? "text-fail" : x.level === "warn" ? "text-warn" : "text-muted-foreground")} />
      <div className="min-w-0 flex-1"><p className="max-w-[76ch] break-words">{x.line && <b className="font-medium">{x.line} </b>}<Linked slug={slug}>{x.read ? `${many(x.read.length, "remark")} the fact-checker left beside the script` : plain(x.text)}</Linked></p>
        {open && <ul className="mt-2 max-w-[76ch] divide-y border-y text-muted-foreground">{x.read!.map((r, i) => <li key={i} className="py-2"><Link href={`/film/${slug}/script/${r.line}`} className="mr-2 font-medium text-foreground underline underline-offset-2">{r.line}</Link>{r.text}</li>)}</ul>}
        {x.news && x.line ? <StillTrue slug={slug} id={x.line}><Button asChild size="xs" variant="ghost"><Link href={`/film/${slug}/${to}`}>See the line</Link></Button></StillTrue> : <div className="mt-1.5 flex flex-wrap gap-2">{x.read && <Button size="xs" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide them" : "Read them"}</Button>}{x.act && <RunButton project={slug} action={x.act} size="xs" variant="outline">{ACT[x.act] ?? "Do it"}</RunButton>}{to && <Button asChild size="xs" variant="outline"><Link href={`/film/${slug}/${to}`}>{x.line ? "See the line" : "See the shot"}</Link></Button>}{x.done && <Button size="xs" variant="outline" onClick={() => void settle(slug, x.text)}><Check />Dealt with</Button>}</div>}</div></div>
  );
}

const Group = ({ title, note, children }: { title: string; note: string; children: ReactNode }) => <section className="mb-10"><h2>{title}</h2><p className="mb-4 text-[13px] text-muted-foreground">{note}</p><div className="space-y-6">{children}</div></section>;

// Fixes that are only in the plan: the rendered video still shows what was wrong, whether you closed the note or not.
function Waiting({ slug, notes }: { slug: string; notes: MyNote[] }) {
  const by = Object.entries(Object.groupBy(notes.filter((n) => n.video === "waiting"), (n) => n.what)).sort(([a], [b]) => (a === "film" ? -1 : b === "film" ? 1 : a.localeCompare(b))); if (!by.length) return null;
  return <section aria-label="Changed, but not in the video yet" className="mb-8 rounded-lg bg-card px-5 py-4"><h2>Changed, but not in the video yet</h2><p className="mt-0.5 max-w-[72ch] text-muted-foreground">These shots changed in the plan. The rendered video, and the editor’s report on it, stay as they were until you render again.</p>
    <ul className="mt-3 divide-y border-t">{by.map(([what, l]) => { const look = l!.filter((n) => n.now === "look").length; return <li key={what} className="flex flex-wrap items-center justify-between gap-3 py-2.5"><span><b className="font-medium">{what === "film" ? "The film" : `Short ${what}`}</b> <span className="text-muted-foreground">{many(l!.length, "note")}{look > 0 && `, ${look} for you to look at first`}</span></span>
      {what === "film" ? <RunButton project={slug} action="render" size="sm" variant={look ? "outline" : "default"}>Render the film</RunButton> : <Button asChild size="sm" variant={look ? "outline" : "default"}><Link href={`/film/${slug}/shorts/${what}`}>Go to {what}</Link></Button>}</li>; })}</ul></section>;
}

// Everything that is not right yet, from your own eyes and from the checks, and what became of it.
export function Corrections({ p }: { p: Project; sel: string | null }) {
  const [tab, setTab] = useState<"now" | "later" | "closed">("now"), { settled, closed: shut } = p.wrong, now = openNow(p), later = p.wrong.list.filter((x) => x.later), closed = tab === "closed", kept = tab === "later" && later.length > 0, list = kept ? later : now, mine = list.filter((x) => x.note).map((x) => x.note!), look = mine.filter((n) => n.now === "look"), open = mine.filter((n) => n.now === "open"), found = list.filter((x) => !x.note);
  return (
    <Page title="Corrections" note="What is not right yet. Your notes come from the Preview: pause the film and press “Something’s wrong”. A note closes only when you have looked and said so." actions={<>{p.film && <Button asChild variant="outline"><Link href={`/film/${p.slug}/preview`}>Watch the film</Link></Button>}<CheckNow slug={p.slug} /></>}>
      <Waiting slug={p.slug} notes={[...mine, ...shut].filter((n) => !p.online?.[n.what])} />
      <div className="mb-6 flex gap-1"><Tab on={!closed && !kept} pick={() => setTab("now")} label="To do" n={now.length} />{later.length > 0 && <Tab on={kept} pick={() => setTab("later")} label="For a new upload" n={later.length} />}<Tab on={closed} pick={() => setTab("closed")} label="Closed" n={shut.length + settled.length} /></div>
      {kept && <p className="mb-6 max-w-[72ch] text-muted-foreground">These are about a video that is on YouTube already, and YouTube cannot swap a video’s file. Nothing here has to be done, unless you upload it again.</p>}
      {closed ? shut.length + settled.length ? <>{!!shut.length && <Group title="Your notes" note="If one of these shots changes, its note asks you to look again.">{[...shut].reverse().map((n) => <NoteCard key={n.id} slug={p.slug} n={n} />)}</Group>}{!!settled.length && <Group title="Dealt with" note="These come back if the check says something new."><ul className="space-y-3">{settled.map((x) => <li key={x.id} className="flex items-start gap-2 text-[13px] leading-snug"><Check className="mt-0.5 size-3.5 shrink-0 text-ok" /><div className="min-w-0 flex-1"><p className="max-w-[76ch] break-words">{plain(x.text)}</p><p className="text-muted-foreground">{ago(x.at!)}</p></div><Button variant="ghost" size="xs" onClick={() => void settle(p.slug, x.text, true)}><Undo2 />Undo</Button></li>)}</ul></Group>}</> : <Empty title="Nothing closed yet" />
        : list.length ? <>{!!look.length && <Group title="Look again" note="These may be right now. Watch the moment, then say so.">{look.map((n) => <NoteCard key={n.id} slug={p.slug} n={n} />)}</Group>}{!!open.length && <Group title="Your notes" note="Waiting for a fix. Change the shot or the words here, or ask Claude Code to “fix the open notes”.">{open.map((n) => <NoteCard key={n.id} slug={p.slug} n={n} />)}</Group>}{!!found.length && <Group title="From the checks" note="The checks know only the fact sheet, so they can be mistaken.">{found.map((x) => <Found key={`${x.kind}${x.id}`} slug={p.slug} x={x} />)}</Group>}</>
        : <Empty title="Nothing to correct">{later.length ? "What was still open about a video on YouTube is kept under “For a new upload”." : "Your notes are closed and the checks have nothing to say."}</Empty>}
    </Page>
  );
}
