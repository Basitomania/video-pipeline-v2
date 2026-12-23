import { useRef, useState } from "react";
import { Link } from "wouter";
import { ExternalLink, FileUp, Lightbulb, Play, Plus, Trash2 } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { IDEAS, api, refresh, useRising, type Search, type Searches } from "@/lib/api";
import { ago, many } from "@/lib/format";
import { Loading, Notes, Oops, Tab } from "@/parts/bits";

const TRENDS = "https://trends.google.com/trends/explore?date=now%207-d&gprop=youtube", OLD = 7 * 864e5;
const nameOf = (l: Searches) => l.about || "All of YouTube";

// Google asks programs not to read its page, so the list comes from you: download it there, drop it here.
function Add({ done }: { done: (id: string) => void }) {
  const [about, setAbout] = useState(""), [over, setOver] = useState(false), [busy, setBusy] = useState(false), input = useRef<HTMLInputElement>(null);
  const take = async (files?: FileList | null) => { const list = [...(files ?? [])]; if (!list.length || busy) return; setBusy(true);
    try { let id = "", n = 0; for (const f of list) { const r = await api<{ id: string; rising: number; top: number }>("/rising", "POST", { text: await f.text(), name: f.name, about }); id = r.id; n += r.rising + r.top; } await refresh(IDEAS); toast.success(`${many(n, "search", "searches")} read`); done(id); } catch (e) { await refresh(IDEAS); toast.error((e as Error).message); } finally { setBusy(false); } };
  return <div className="grid gap-5 text-left">
    <ol className="list-decimal space-y-2 pl-5 marker:text-muted-foreground">
      <li><a href={TRENDS} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2">Open Google Trends<ExternalLink className="size-3" /></a> and check it says <b className="font-medium">YouTube Search</b>, not Web Search. The file does not say which it was.</li>
      <li>Leave its search box empty for all of YouTube, or type a subject, such as a country or a war. Pick a place, and the past 7 days or longer.</li>
      <li>Press <b className="font-medium">Download CSV</b> above “Rising searches”. The one for “Top searches” can be added too.</li>
    </ol>
    <div className="grid gap-1.5"><Label htmlFor="about">The subject you typed there</Label><Input id="about" value={about} maxLength={100} onChange={(e) => setAbout(e.target.value)} placeholder="Leave empty for all of YouTube" /></div>
    <input ref={input} type="file" multiple accept=".csv,text/csv,text/plain" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { void take(e.target.files); e.target.value = ""; }} />
    <button type="button" disabled={busy} onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files); }}
      className={cn("flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-8 hover:bg-accent/50", over && "border-foreground bg-accent")}><FileUp className="size-5 text-muted-foreground" /><span className="font-medium">{busy ? "Reading" : "Choose the file, or drop it here"}</span></button>
  </div>;
}

const Row = ({ s, n }: { s: Search; n: number }) => (
  <li className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b py-2.5 last:border-0">
    <span className="w-6 text-right text-[13px] text-muted-foreground tabular-nums">{n}</span><span className="min-w-40 flex-1 font-medium break-words">{s.q}</span>
    <span className={cn("w-24 text-right text-[13px] tabular-nums max-md:w-auto", s.value === "Breakout" ? "font-medium text-ok" : "text-muted-foreground")}>{s.value}</span>
    <span className="flex gap-1 max-md:w-full max-md:pl-9"><Button asChild variant="outline" size="xs"><Link href={`/ideas?${new URLSearchParams({ about: s.q })}`} aria-label={`Find the history behind “${s.q}”`}><Lightbulb />Find its history</Link></Button>
      <Button asChild variant="ghost" size="xs"><a href={`https://www.youtube.com/results?${new URLSearchParams({ search_query: s.q })}`} target="_blank" rel="noreferrer" aria-label={`See the videos for “${s.q}” on YouTube`}><Play />See videos</a></Button></span>
  </li>
);

export function Rising() {
  const q = useRising(), [open, setOpen] = useState(""), [adding, setAdding] = useState(false), [part, setPart] = useState<"rising" | "top">("rising");
  if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />;
  const lists = q.data.lists, l = lists.find((x) => x.id === open) ?? lists[0];
  if (!l) return <section className="mx-auto max-w-[620px] rounded-lg border border-dashed px-8 py-10 max-md:px-5"><h2 className="mb-4">Add this week's list</h2><Add done={setOpen} /></section>;
  const which = l[part] ? part : l.rising ? "rising" : "top", d = l[which]!;
  return <>
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2"><div className="flex flex-wrap gap-1" role="group" aria-label="Which list">{lists.map((x) => <Tab key={x.id} on={x.id === l.id} pick={() => setOpen(x.id)} label={nameOf(x)} n={(x.rising ?? x.top)!.rows.length} />)}</div>
      <Dialog open={adding} onOpenChange={setAdding}><DialogTrigger asChild><Button size="sm" variant="outline"><Plus />Add a list</Button></DialogTrigger><DialogContent className="sm:max-w-[560px]"><DialogHeader><DialogTitle>Add a list from Google Trends</DialogTitle><DialogDescription>A new list about the same subject takes the place of the old one.</DialogDescription></DialogHeader><Add done={(id) => { setOpen(id); setAdding(false); }} /></DialogContent></Dialog></div>
    <div className="mb-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[13px] text-muted-foreground">
      <p>{which === "rising" ? "Fastest growing first. Breakout means up 5,000% or more." : "Most searched first, out of 100."} From Google Trends, added {ago(d.at)}.</p>
      <div className="flex items-center gap-1">{l.rising && l.top && (["rising", "top"] as const).map((k) => <Tab key={k} on={which === k} pick={() => setPart(k)} label={k === "rising" ? "Rising" : "Top"} n={l[k]!.rows.length} />)}
        <Button variant="ghost" size="xs" aria-label={`Remove the list ${nameOf(l)}`} onClick={async () => { try { await api(`/rising/${l.id}`, "DELETE"); } catch (e) { toast.error((e as Error).message); } await refresh(IDEAS); }}><Trash2 />Remove</Button></div></div>
    {Date.now() - new Date(d.at).getTime() > OLD && <div className="mb-3"><Notes list={[{ level: "warn", text: "This list is over a week old. Add a new one to see what is rising now." }]} /></div>}
    <ol>{d.rows.map((s, i) => <Row key={s.q} s={s} n={i + 1} />)}</ol>
  </>;
}
