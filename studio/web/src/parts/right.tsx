import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { Check, LoaderCircle, TriangleAlert, Undo2, X } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, refresh, type Level, type Settled } from "@/lib/api";
import { ago } from "@/lib/format";

// A note about a shot, or with `line` about a spoken line. The checker knows only the fact sheet, so it can be mistaken: then
// you say the words are right and how you know, and the note goes. `shot` shows which shot it is about, with a way there.
const where = (slug: string, id: string, line?: boolean) => `/projects/${slug}/${line ? "lines" : "scenes"}/${id}/right`;
export function ScreenNote({ slug, scene, path, level, says, shot, line }: { slug: string; scene: string; path: string; level: Level; says: string; shot?: boolean; line?: boolean }) {
  const [open, setOpen] = useState(false), [why, setWhy] = useState(""), [busy, setBusy] = useState(false), I = level === "fail" ? X : TriangleAlert, id = `why-${scene}-${path}`;
  const save = async () => {
    if (why.trim().length < 3 || busy) return; setBusy(true);
    try { await api(where(slug, scene, line), "POST", { path, why }); await refresh(slug); toast.success(`${scene}: marked as right`); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="flex gap-2 text-[13px] leading-snug"><I aria-label={level === "fail" ? "To fix" : "To check"} className={cn("mt-0.5 size-3.5 shrink-0", level === "fail" ? "text-fail" : "text-warn")} />
      <div className="min-w-0 flex-1"><p className="break-words">{shot && !scene.endsWith("-CARD") && <b className="font-medium">{scene} </b>}{says}</p>
        {open ? <form className="mt-2" onSubmit={(e) => { e.preventDefault(); void save(); }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } }}>
          <label htmlFor={id} className="text-muted-foreground">How do you know it is right?</label><Input id={id} autoFocus value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} placeholder={line ? "May 1 to May 11 is ten days" : "It is the letter's own title"} className="mt-1" />
          <div className="mt-2 flex gap-2"><Button type="submit" size="xs" disabled={busy || why.trim().length < 3}>{busy && <LoaderCircle className="animate-spin" />}Save</Button><Button type="button" variant="ghost" size="xs" onClick={() => setOpen(false)}>Cancel</Button></div></form>
        : <div className="mt-1.5 flex gap-2"><Button variant="outline" size="xs" aria-label={`This is right: ${scene}`} onClick={() => setOpen(true)}><Check />This is right</Button>{shot && !scene.endsWith("-CARD") && <Button asChild variant="ghost" size="xs"><Link href={`/film/${slug}/${line ? "script" : "storyboard"}/${scene}`}>{line ? "See the line" : "See the shot"}</Link></Button>}</div>}</div></div>
  );
}

export const Answered = ({ slug, scene, list, line }: { slug: string; scene: string; list: Settled[]; line?: boolean }): ReactNode => <ul className="space-y-3">{list.map((r) => <li key={r.path} className="flex items-start gap-2 text-[13px] leading-snug"><Check className="mt-0.5 size-3.5 shrink-0 text-ok" /><div className="min-w-0 flex-1 break-words"><p>{r.item}</p><p className="text-muted-foreground">{r.why} · {ago(r.at)}</p></div>
  <Button variant="ghost" size="xs" aria-label={`Check “${r.item}” again`} onClick={async () => { try { await api(where(slug, scene, line), "POST", { path: r.path, back: true }); await refresh(slug); toast.success(`${scene}: the note is back`); } catch (e) { toast.error((e as Error).message); } }}><Undo2 />Undo</Button></li>)}</ul>;
