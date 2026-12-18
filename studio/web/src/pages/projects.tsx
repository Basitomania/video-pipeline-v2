import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Plus } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useProjects, type Setup, type Summary } from "@/lib/api";
import { ago, clock } from "@/lib/format";
import { Empty, Loading, Notes, Oops, Page, stageLevel, stageWord } from "@/parts/bits";
import { RunButton } from "@/parts/run";

const slugify = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").split("-").slice(0, 5).join("-").slice(0, 48);

function NewFilm({ taken, setup }: { taken: string[]; setup: Setup }) {
  const [open, setOpen] = useState(false), [topic, setTopic] = useState(""), [angle, setAngle] = useState(""), [minutes, setMinutes] = useState(10), [name, setName] = useState(""), [, go] = useLocation();
  const slug = name || slugify(topic), clash = taken.includes(slug), ready = topic.trim().length >= 8 && /^[a-z0-9][a-z0-9-]*$/.test(slug) && !clash && minutes >= 2 && minutes <= 60;
  return (
    <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button><Plus />New film</Button></DialogTrigger>
      <DialogContent className="sm:max-w-[560px]"><DialogHeader><DialogTitle>New film</DialogTitle><DialogDescription>Claude researches the topic, checks the facts, and writes the script and picture plan. You see the cost before it starts.</DialogDescription></DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5"><Label htmlFor="topic">Topic</Label><Textarea id="topic" rows={2} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="The 1903 Hay-Bunau-Varilla Treaty: how the United States got the Panama Canal Zone" /></div>
          <div className="grid gap-1.5"><Label htmlFor="angle">Angle <span className="font-normal text-muted-foreground">optional</span></Label><Textarea id="angle" rows={2} value={angle} onChange={(e) => setAngle(e.target.value)} placeholder="Told through the treaty's own words" /></div>
          <div className="grid grid-cols-[8rem_1fr] gap-4"><div className="grid gap-1.5"><Label htmlFor="min">Minutes</Label><Input id="min" type="number" min={2} max={60} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></div>
            <div className="grid gap-1.5"><Label htmlFor="name">Folder name</Label><Input id="name" value={slug} aria-invalid={clash} onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 48))} /></div></div>
          {clash && <p className="text-[13px] text-fail">There is already a film called {slug}.</p>}
          {!setup.claude && <Notes list={[{ level: "warn", text: "Claude is not set up yet. In a terminal, run: ant auth login" }]} />}
        </div>
        <DialogFooter><RunButton project={slug || "x"} action="script" params={{ topic: topic.trim(), angle: angle.trim(), minutes }} disabled={!ready || !setup.claude} then={() => { setOpen(false); go(`/film/${slug}`); }}>See the cost</RunButton></DialogFooter>
      </DialogContent></Dialog>
  );
}

const Row = ({ s }: { s: Summary }) => (
  <Link href={`/film/${s.slug}`} className="group grid grid-cols-[13rem_1fr_auto] items-center gap-5 py-4 max-md:grid-cols-[7rem_1fr]">
    <div className="aspect-video overflow-hidden rounded-md bg-well">{s.frame && <img src={`/media/project/${s.slug}/runs/${s.frame}`} alt="" className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" />}</div>
    <div className="min-w-0"><h2 className="truncate group-hover:underline">{s.title}</h2><p className="truncate text-muted-foreground">{s.slug} · {s.seconds ? clock(s.seconds) : s.minutes ? `${s.minutes} min planned` : "not planned yet"}{s.at ? ` · changed ${ago(s.at)}` : ""}</p></div>
    <ol className="flex gap-4 text-[13px] text-muted-foreground max-lg:hidden">{(s.stages ?? []).map((x) => <li key={x.id} className="grid justify-items-center gap-1.5 capitalize" title={stageWord(x.state)}><i className={cn("size-2 rounded-full", { ok: "bg-ok", warn: "bg-warn", fail: "bg-fail", idle: "border border-muted-foreground", live: "", info: "" }[stageLevel(x.state)])} /><span>{x.id}<span className="sr-only">: {stageWord(x.state)}</span></span></li>)}</ol>
  </Link>
);

export function Projects() {
  const q = useProjects(); if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />;
  const { setup } = q.data, real = q.data.projects.filter((p) => !p.slug.startsWith("_")), tests = q.data.projects.filter((p) => p.slug.startsWith("_"));
  const missing = [!setup.elevenlabs && "The ElevenLabs key is missing, so narration cannot be recorded. Add ELEVENLABS_API_KEY=... to the .env file in video-pipeline-v2.", !setup.claude && "Claude is not set up, so scripts cannot be written. In a terminal, run: ant auth login", !setup.blender && "Blender is not installed, so 3D scenes cannot be rendered.", !setup.ffmpeg && "ffmpeg is not installed, so nothing can be rendered.", !setup.python && "The Python folder (.venv) is missing, so sound cannot be mixed. The README says how to make it."].filter(Boolean) as string[];
  return (
    <Page title="Films" actions={<NewFilm taken={q.data.projects.map((p) => p.slug)} setup={setup} />}>
      {missing.length > 0 && <div className="mb-6 rounded-lg bg-card px-4 py-3"><Notes list={missing.map((text) => ({ level: "warn", text }))} /></div>}
      {real.length ? <div className="divide-y border-y">{real.map((s) => <Row key={s.slug} s={s} />)}</div> : <Empty title="No films yet">Start with a topic. You approve the cost first.</Empty>}
      {tests.length > 0 && <details className="mt-8"><summary className="text-[13px] text-muted-foreground hover:text-foreground">Test projects ({tests.length})</summary><div className="mt-2 divide-y border-y">{tests.map((s) => <Row key={s.slug} s={s} />)}</div></details>}
    </Page>
  );
}
