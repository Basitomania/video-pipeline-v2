import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, onJobEnd, qc, useJobs, type Job, type Quote } from "@/lib/api";
import { money, size, many } from "@/lib/format";
import { cn } from "cn";

// Starting work. Free things start at once. Anything that costs money or downloads files first shows what, how much and
// from where; the server gives that a token and refuses to start without it.
type Ask = { project: string; action: string; params: Record<string, unknown>; quote: Quote; title: string; then?: (j: Job) => void };
const Ctx = createContext<(project: string, action: string, params?: Record<string, unknown>, opts?: { title?: string; then?: (j: Job) => void; quiet?: boolean }) => Promise<void>>(async () => {});
export const useRun = () => useContext(Ctx);

export function RunProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<Ask | null>(null), [sending, setSending] = useState(false), [, go] = useLocation();
  const start = async (a: Omit<Ask, "quote" | "title">, token?: string, quiet?: boolean) => {
    const j = await api<Job>("/jobs", "POST", { project: a.project, action: a.action, params: a.params, token });
    qc.setQueryData<Job[]>(["jobs"], (l) => (l && !l.some((x) => x.id === j.id) ? [j, ...l] : l));
    if (!quiet) toast(j.state === "queued" ? `${j.label} is next in line` : `${j.label} started`, { action: { label: "See the log", onClick: () => go(`/runs/${j.id}`) } });
    a.then?.(j);
  };
  const run: ReturnType<typeof useRun> = async (project, action, params = {}, o = {}) => {
    try {
      const quote = await api<Quote>("/quote", "POST", { project, action, params });
      if (quote.free) await start({ project, action, params, then: o.then }, undefined, o.quiet);
      else setAsk({ project, action, params, quote, title: o.title ?? "", then: o.then });
    } catch (e) { toast.error((e as Error).message); }
  };
  useEffect(() => { const f = (j: Job) => { if (j.action === "plan" && j.state === "done") return;
    if (j.state === "done") toast.success(`${j.label}: done`); else if (j.state === "failed") toast.error(`${j.label} failed`, { description: j.error?.split("\n").at(-1), action: { label: "See the log", onClick: () => go(`/runs/${j.id}`) }, duration: 12000 }); };
    onJobEnd.add(f); return () => { onJobEnd.delete(f); }; }, [go]);
  const q = ask?.quote, paid = q?.usd !== undefined, cost = paid ? `${q!.about ? "up to about " : ""}${money(q!.usd!)}` : "";
  return (
    <Ctx.Provider value={run}>{children}
      <Dialog open={!!ask} onOpenChange={(o) => !o && !sending && setAsk(null)}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader><DialogTitle>{q?.heading ?? (paid ? `Spend ${cost} with ${q!.pays}?` : q?.mb ? `Download ${size(q.mb)}?` : "Go ahead?")}</DialogTitle><DialogDescription>{ask?.title ? `${ask.title}. ` : ""}{q?.detail}</DialogDescription></DialogHeader>
          {!!q?.off?.length && <section className="rounded-md border px-3 py-2.5 text-[13px]"><h3 className="font-medium">The planned pictures are off your target for screen time</h3><ul className="mt-1.5 space-y-1.5">{q.off.map((r) => <li key={r.kind}>{r.name}: {r.now}%, target {r.target}%<span className="line-clamp-2 text-muted-foreground max-sm:line-clamp-1">{r.why || "It gave no reason."}</span></li>)}</ul>
            <p className="mt-2 text-muted-foreground">Going ahead accepts this. Or <Link href={`/film/${ask!.project}/agent/target`} onClick={() => setAsk(null)} className="underline underline-offset-2 hover:text-foreground">plan the pictures again</Link> first; the words stay as they are.</p></section>}
          {!!q?.items?.length && <ul className={cn("divide-y overflow-auto rounded-md border bg-well text-[13px]", q.off?.length ? "max-h-[16vh]" : "max-h-[40vh]")}>{q.items.map((i, k) => <li key={k} className="flex items-baseline gap-3 px-3 py-2"><span className="min-w-0 flex-1 break-words">{i.scene && <b className="mr-2 font-medium">{i.scene}</b>}{i.title}{(i.from || i.licence) && <span className="block text-muted-foreground">{[i.from, i.licence].filter(Boolean).join(" · ")}</span>}</span>{i.mb != null && <span className="text-muted-foreground">{size(i.mb)}</span>}{i.usd != null && <span className="text-muted-foreground">{i.usd ? money(i.usd) : "Free"}</span>}</li>)}</ul>}
          {q?.first && <p className="text-[13px] text-warn">{q.first} <Link href={`/film/${ask!.project}/corrections`} onClick={() => setAsk(null)} className="underline underline-offset-2">See what is open</Link></p>}
          {q?.stop && <p role="alert" className="text-[13px] text-warn">{q.stop}</p>}
          <DialogFooter><Button variant="ghost" disabled={sending} onClick={() => setAsk(null)}>Not now</Button>
            <Button disabled={sending || !!q?.stop} onClick={async () => { setSending(true); try { await start(ask!, q!.token); setAsk(null); } catch (e) { toast.error((e as Error).message); setAsk(null); } finally { setSending(false); } }}>{sending && <LoaderCircle className="animate-spin" />}{q?.yes ?? (paid ? `Spend ${q!.about ? "up to " : ""}${money(q!.usd!)}` : q?.mb ? `Download ${q.items ? many(q.items.length, "file") : ""}` : "Go ahead")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Ctx.Provider>
  );
}

// A button for one action. While that action is waiting or running it says so and cannot be pressed twice.
export function RunButton({ project, action, params, title, children, then, ...rest }: { project: string; action: string; params?: Record<string, unknown>; title?: string; then?: (j: Job) => void } & Omit<ComponentProps<typeof Button>, "onClick" | "title">) {
  const run = useRun(), { data: jobs } = useJobs(), [asking, set] = useState(false);
  const mine = jobs?.find((j) => j.project === project && j.action === action && ["queued", "running"].includes(j.state) && JSON.stringify(j.params) === JSON.stringify(params ?? {}));
  return <Button {...rest} disabled={rest.disabled || asking || !!mine} onClick={async () => { set(true); try { await run(project, action, params, { title, then }); } finally { set(false); } }}>{(asking || mine?.state === "running") && <LoaderCircle className="animate-spin" />}{mine ? (mine.state === "queued" ? "Waiting its turn" : "Running") : children}</Button>;
}
