import { useState, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useChecks, useJobs } from "@/lib/api";
import { ago, many, money } from "@/lib/format";
import { useRun } from "@/parts/run";

const Row = ({ title, children, button }: { title: string; children: ReactNode; button?: ReactNode }) => (
  <div className="flex items-start justify-between gap-5 py-4 max-sm:flex-col max-sm:gap-3"><div className="min-w-0"><h3 className="font-medium">{title}</h3><div className="mt-0.5 text-[13px] text-muted-foreground">{children}</div></div>{button}</div>
);

// Asks the price; the window closes when the question about it opens.
function Go({ slug, close, action, params, quiet, children }: { slug: string; close: () => void; action: string; params?: Record<string, unknown>; quiet?: boolean; children: string }) {
  const [asking, set] = useState(false), { data: jobs } = useJobs(), run = useRun(), j = jobs?.find((x) => x.project === slug && x.action === action && ["queued", "running"].includes(x.state));
  return <Button size="sm" variant={quiet ? "outline" : "default"} className="shrink-0" disabled={asking || !!j} onClick={async () => { set(true); try { await run(slug, action, params); } finally { set(false); close(); } }}>{(asking || j?.state === "running") && <LoaderCircle className="animate-spin" />}{j ? (j.state === "queued" ? "Waiting its turn" : "Running") : children}</Button>;
}

const PART = { lines: "the words", screen: "what is on screen", news: "the news", editor: "the editor’s look at the film" };
// Every check there is, when it last ran, and what it costs to run now. The price is asked once more before anything is spent.
export function CheckNow({ slug }: { slug: string }) {
  const [open, set] = useState(false), { data: c, error } = useChecks(slug, open), own = { slug, close: () => set(false) };
  const r = c?.round, s = c?.screen, n = c?.news, t = c?.story, l = c?.lines, todo = l ? l.unchecked + l.source : 0;
  return (
    <Dialog open={open} onOpenChange={set}>
      <DialogTrigger asChild><Button>Check now</Button></DialogTrigger>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader><DialogTitle>Check the film</DialogTitle><DialogDescription>What a check finds comes onto this page. No check changes the film.</DialogDescription></DialogHeader>
        {error ? <p className="text-[13px]">{error.message}</p> : !c ? <div className="h-48 animate-pulse rounded-md bg-muted" aria-busy="true" aria-label="Loading" /> : <div className="divide-y border-y">
          {r && c.lines && <Row title="Everything that changed" button={r.needs.length ? <Go {...own} action="check-round">See the cost</Go> : <span className="shrink-0 text-[13px] text-muted-foreground">Nothing to check</span>}>
            {r.needs.length ? <>One price, and only what is needed now: {new Intl.ListFormat("en-GB").format(r.needs.map((x) => PART[x]))}. Fix what you still want to change first, so that you pay once.</> : `No check has to be run again before the upload.${r.off ? " You ticked off the news check." : ""}`}{r.late && " The editor has to wait for a render: the film changed since the last one."}</Row>}
          <Row title="Numbers, dates, names and quotations" button={<span className="shrink-0 text-[13px] text-muted-foreground">Free</span>}>Compared with your facts after every change, by itself.</Row>
          <Row title="The words, at their source" button={l && (todo ? <Go {...own} action="check-lines">{`Fact-check ${many(todo, "line")}`}</Go> : <span className="shrink-0 text-[13px] text-muted-foreground">Nothing to check</span>)}>
            {!l ? "Comes after the script." : todo ? <>Claude opens the sources and compares. {[l.unchecked && `${many(l.unchecked, "line has", "lines have")} not been fact-checked as they read now`, l.source && `${many(l.source, "line")} passed without the source being opened`].filter(Boolean).join(", and ")}. You see the price before it starts.</> : `Every line was fact-checked as it reads now${l.bad ? `, and ${many(l.bad, "is", "are")} still to change` : ""}.`}</Row>
          <Row title="The story" button={t && <Go {...own} action="check-story" quiet={!!t.at && !t.changed}>{`Check the story, ${money(t.low)} to ${money(t.high)}`}</Go>}>
            {!t ? "Comes after the script." : <>Claude reads the script as a first-time viewer and says what is missing. {t.at ? `Last run ${ago(t.at)}. ${t.changed ? "The script has changed since." : t.gaps ? `${many(t.gaps, "gap")} found.` : "Nothing was missing."}` : "Not run yet."}</>}</Row>
          <Row title="What is written on screen" button={s && (s.left.shots ? <Go {...own} action="check-screen">{`Check ${many(s.left.shots, "shot")}, about ${money(s.left.usd)}`}</Go> : <Go {...own} action="check-screen" params={{ again: true }} quiet>{`Check all again, about ${money(s.all.usd)}`}</Go>)}>
            {!s ? "Comes after the script." : <>Claude reads the words on every shot against your facts. {s.at ? `Last run ${ago(s.at)}. ${s.left.shots ? `${many(s.left.shots, "shot has", "shots have")} changed since.` : "Nothing has changed since."}` : "Not run yet."}</>}</Row>
          <Row title="What the film says about today" button={n && <Go {...own} action="check-news" quiet={n.fresh && !n.edited}>{`Check the news, ${money(n.low)} to ${money(n.high)}`}</Go>}>
            {!n ? "Comes after the script." : <>Claude looks it up in recent news, the Shorts included. {n.at ? `Last run ${ago(n.at)}.${n.edited ? " Some of the words have changed since." : ""}` : "Not run yet."}</>}</Row>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
