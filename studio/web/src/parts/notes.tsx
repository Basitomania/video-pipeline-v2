import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { Check, CircleAlert, Eye, LoaderCircle, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api, refresh, type MyNote } from "@/lib/api";
import { ago, clock, kind } from "@/lib/format";
import { State } from "@/parts/bits";

const WHY = { changed: "The shot has changed since you wrote this.", fixed: "Said to be fixed.", again: "You closed this, but the shot has changed since.", gone: "This shot is no longer in the film." };
const tell = async (slug: string, id: string, body: object, done: string) => { try { await api(`/projects/${slug}/notes/${id}`, "POST", body); await refresh(slug); toast.success(done); return true; } catch (e) { toast.error((e as Error).message); return false; } };

// A few words, and a button. Enter with Cmd or Ctrl saves, Escape gives up.
export function Say({ label, hint, start = "", need = true, button, save, close }: { label: string; hint?: string; start?: string; need?: boolean; button: string; save: (t: string) => Promise<boolean>; close: () => void }) {
  const [text, setText] = useState(start), [busy, setBusy] = useState(false), ok = !need || text.trim().length > 2;
  const go = async () => { if (!ok || busy) return; setBusy(true); if (await save(text)) close(); else setBusy(false); };
  return <form onSubmit={(e) => { e.preventDefault(); void go(); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") close(); if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void go(); } }}>
    <label className="grid gap-1.5 text-[13px] text-muted-foreground">{label}<Textarea autoFocus value={text} maxLength={1000} rows={3} onChange={(e) => setText(e.target.value)} placeholder={hint} className="bg-background text-foreground" /></label>
    <div className="mt-2 flex gap-2"><Button type="submit" size="sm" disabled={!ok || busy}>{busy && <LoaderCircle className="animate-spin" />}{button}</Button><Button type="button" size="sm" variant="ghost" onClick={close}>Cancel</Button></div></form>;
}

export const NewNote = ({ slug, what, frame, where, close }: { slug: string; what: string; frame: number; where: string; close: () => void }) => <section className="mb-6 rounded-lg border bg-card p-4"><h2 className="mb-2">Something’s wrong at {where}</h2>
  <Say label="What is wrong, and what should it be?" hint="The page shows the wrong name" button="Save the note" close={close} save={async (text) => { try { const r = await api<{ id: string; shot: string }>(`/projects/${slug}/notes`, "POST", { what, frame, text }); await refresh(slug); toast.success(`Noted on ${r.shot}`); return true; } catch (e) { toast.error((e as Error).message); return false; } }} /></section>;

// One note, wherever it is shown. `see` jumps there on the page that plays the film; elsewhere it is a link to that page.
export function NoteCard({ slug, n, small, see }: { slug: string; n: MyNote; small?: boolean; see?: () => void }) {
  const [form, setForm] = useState<"still" | "edit" | null>(null), [big, setBig] = useState(false), film = n.what === "film", said = n.why === "fixed" ? n.log.filter((l) => l.what === "fixed").at(-1)?.text : null, more = n.log.filter((l) => l.what === "still" && l.text), off = n.now === "closed";
  const pic = n.picture && <button onClick={() => setBig(!big)} aria-label={big ? "Make the picture smaller" : "Make the picture larger"} className={cn("shrink-0 self-start overflow-hidden rounded bg-well", big ? "w-full" : "w-40")}><img src={`/media/project/${slug}/notes/${n.id}.jpg?${n.picture}`} alt={`${n.shot} when you wrote this`} className={cn("w-full", big ? "max-h-[70vh] object-contain" : film ? "aspect-video object-cover" : "aspect-[4/5] object-cover")} /></button>;
  const at = n.frame == null ? null : see ? <Button size="xs" variant="outline" onClick={see}><Eye />See it</Button> : <Button asChild size="xs" variant="outline"><Link href={`/film/${slug}/preview?play=${n.what}&frame=${n.frame}`}><Eye />See it</Link></Button>;
  return (
    <article aria-label={`Note ${n.id}`} className={cn("flex gap-4", (big || small) && "flex-col gap-2.5")}>{!small && pic}
      <div className="min-w-0 flex-1"><p className={cn("max-w-[68ch] break-words whitespace-pre-wrap", off && "text-muted-foreground")}>{n.text}</p>{more.map((l) => <p key={l.at} className="mt-1 max-w-[68ch] break-words whitespace-pre-wrap">{l.text}</p>)}
        <p className="mt-1 text-[13px] text-muted-foreground">{[film ? n.shot : `Short ${n.what}, ${n.shot}`, n.visual && kind(n.visual), n.time != null && clock(n.time), off ? `closed ${ago(n.log.at(-1)?.at ?? n.at)}` : `noted ${ago(n.at)}`, off && n.video === "in" && "in the video"].filter(Boolean).join(" · ")}</p>
        {n.why && <p className="mt-1.5 text-[13px] text-live">{said ? `Fixed: ${said.replace(/[^.!?]$/, "$&.")}` : WHY[n.why]}{n.why !== "gone" && " Is it right now?"}</p>}
        {n.video === "waiting" ? <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground"><State level="idle" className="text-foreground">Not in the video yet</State>{off ? `Render ${film ? "the film" : n.what} to put it there.` : `“See it” plays the plan. Render ${film ? "the film" : n.what} once it is right.`}</p> : n.video === "in" && !off && n.why !== "gone" && <p className="mt-1.5"><State level="ok">In the video</State></p>}
        {form === "still" ? <div className="mt-2.5 max-w-[60ch]"><Say need={false} label="What is still wrong? (you can leave this empty)" button="Keep it open" close={() => setForm(null)} save={(text) => tell(slug, n.id, { do: "still", text }, `${n.shot}: still open`)} /></div>
          : form === "edit" ? <div className="mt-2.5 max-w-[60ch]"><Say label="Your note" start={n.text} button="Save" close={() => setForm(null)} save={(text) => tell(slug, n.id, { do: "edit", text }, "Note changed")} /></div>
          : <div className="mt-2.5 flex flex-wrap items-center gap-2">{off ? <><Button size="xs" variant="outline" onClick={() => void tell(slug, n.id, { do: "reopen" }, `${n.shot}: open again`)}><RotateCcw />Open it again</Button>{at}</>
            : <>{n.now === "look" && at}<Button size="xs" variant={n.now === "look" ? "default" : "outline"} onClick={() => void tell(slug, n.id, { do: "close" }, `${n.shot}: closed`)}><Check />It’s right now</Button>{n.now === "look" ? <Button size="xs" variant="outline" onClick={() => setForm("still")}><CircleAlert />Still wrong</Button> : at}
              {film && !small && n.line && n.why !== "gone" && <><Button asChild size="xs" variant="ghost"><Link href={`/film/${slug}/storyboard/${n.shot}`}>Change the shot</Link></Button><Button asChild size="xs" variant="ghost"><Link href={`/film/${slug}/script/${n.line}`}>Change the words</Link></Button></>}
              {!film && !small && n.why !== "gone" && <Button asChild size="xs" variant="ghost"><Link href={`/film/${slug}/shorts/${n.what}`}>Change its words</Link></Button>}
              <Button size="icon-xs" variant="ghost" aria-label="Change this note" title="Change this note" onClick={() => setForm("edit")}><Pencil /></Button></>}
            <Button size="icon-xs" variant="ghost" aria-label="Delete this note" title="Delete this note" onClick={() => { if (confirm("Delete this note?")) void tell(slug, n.id, { do: "remove" }, "Note deleted"); }}><Trash2 /></Button></div>}</div></article>
  );
}

// Your notes beside the thing you are correcting.
export const NotesHere = ({ slug, list, see }: { slug: string; list: MyNote[]; see?: (n: MyNote) => void }): ReactNode => list.length ? <section><h3 className="mb-2 font-medium">{list.length > 1 ? "Your notes" : "Your note"}</h3><div className="space-y-4">{list.map((n) => <NoteCard key={n.id} slug={slug} n={n} small see={see && (() => see(n))} />)}</div></section> : null;
