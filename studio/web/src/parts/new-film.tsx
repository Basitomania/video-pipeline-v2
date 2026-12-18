import { useState } from "react";
import { useLocation } from "wouter";
import { Clapperboard, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Idea, Setup } from "@/lib/api";
import { slugify } from "@/lib/format";
import { Notes } from "@/parts/bits";
import { RunButton } from "@/parts/run";

// Starts a film: from nothing, or from an idea, whose words are filled in and can still be changed.
export function NewFilm({ taken, setup, idea }: { taken: string[]; setup: Setup; idea?: Idea }) {
  const [open, setOpen] = useState(false), [topic, setTopic] = useState(idea?.topic ?? ""), [angle, setAngle] = useState(idea?.brief ?? ""), [minutes, setMinutes] = useState(idea?.minutes ?? 10), [name, setName] = useState(idea ? slugify(idea.title) : ""), [, go] = useLocation();
  const slug = name || slugify(topic), clash = taken.includes(slug), ready = topic.trim().length >= 8 && /^[a-z0-9][a-z0-9-]*$/.test(slug) && !clash && minutes >= 2 && minutes <= 60;
  return (
    <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button>{idea ? <><Clapperboard />Make this film</> : <><Plus />New film</>}</Button></DialogTrigger>
      <DialogContent className="sm:max-w-[560px]"><DialogHeader><DialogTitle>{idea ? "Make this film" : "New film"}</DialogTitle><DialogDescription>Claude researches the topic, checks the facts, and writes the script and picture plan. You see the cost before it starts.</DialogDescription></DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5"><Label htmlFor="topic">Topic</Label><Textarea id="topic" rows={2} maxLength={400} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="The Suez Crisis of 1956: how Britain and France lost a canal" /></div>
          <div className="grid gap-1.5"><Label htmlFor="angle">Angle <span className="font-normal text-muted-foreground">optional</span></Label><Textarea id="angle" rows={idea ? 5 : 2} maxLength={600} value={angle} onChange={(e) => setAngle(e.target.value)} placeholder="Told through the diplomatic cables" /></div>
          <div className="grid grid-cols-[8rem_1fr] gap-4"><div className="grid gap-1.5"><Label htmlFor="min">Minutes</Label><Input id="min" type="number" min={2} max={60} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></div>
            <div className="grid gap-1.5"><Label htmlFor="name">Folder name</Label><Input id="name" value={slug} aria-invalid={clash} onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 48))} /></div></div>
          {clash && <p className="text-[13px] text-fail">There is already a film called {slug}.</p>}
          {!setup.claude && <Notes list={[{ level: "warn", text: "Claude is not set up yet. In a terminal, run: ant auth login" }]} />}
        </div>
        <DialogFooter><RunButton project={slug || "x"} action="script" params={{ topic: topic.trim(), angle: angle.trim(), minutes, ...(idea ? { idea: idea.id } : {}) }} disabled={!ready || !setup.claude} then={() => { setOpen(false); go(`/film/${slug}`); }}>See the cost</RunButton></DialogFooter>
      </DialogContent></Dialog>
  );
}
