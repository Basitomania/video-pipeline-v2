import { useEffect, useRef, useState } from "react";
import { Link, useSearch } from "wouter";
import { Flag, Pause, Pencil, Play, SkipBack, SkipForward } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBoard, usePublish, type Project } from "@/lib/api";
import { clock, kind } from "@/lib/format";
import { Empty, State } from "@/parts/bits";
import { NewNote, NotesHere } from "@/parts/notes";
import { RunButton } from "@/parts/run";
import { Strip } from "@/parts/strip";

// How fast it plays: kept for next time. < and > change it, as on YouTube.
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2], KEPT = "studio-speed", kept = () => { const v = Number(localStorage.getItem(KEPT)); return SPEEDS.includes(v) ? v : 1; };

// Just inside a shot: its first third of a second still shows the shot before, dissolving.
const into = (s: { from: number; frames: number }) => s.from + Math.min(24, Math.floor(s.frames / 2));

// The film as it stands now, before anything is rendered. It follows every saved edit within a second or two.
export function Preview({ p, sel }: { p: Project; sel: string | null }) {
  const q = new URLSearchParams(useSearch()), from = p.shots.find((s) => s.id === sel), begin = useRef({ what: /^S\d+$/.test(q.get("play") ?? "") ? q.get("play")! : "film", frame: Math.max(0, Math.floor(Number(q.get("frame")) || 0)) || (from ? into(from) : 0) }).current; // where to open; a note leads to its own moment
  const frameBox = useRef<HTMLIFrameElement>(null), [what, setWhat] = useState(begin.what), [frame, setFrame] = useState(begin.frame), [noting, setNoting] = useState<number | null>(null), [playing, setPlaying] = useState(false), [error, setError] = useState(""), [size, setSize] = useState({ frames: 1, fps: 30 }), [ready, setReady] = useState(false), [speed, setSpeed] = useState(kept), { data: b } = useBoard(p.slug), { data: pub } = usePublish(p.slug);
  const say = (m: object) => frameBox.current?.contentWindow?.postMessage({ to: "player", ...m }, location.origin), film = what === "film", short = pub?.shorts.find((s) => s.id === what);
  const seek = (f: number) => { setFrame(f); say({ do: "seek", frame: f }); };
  useEffect(() => { const f = (e: MessageEvent) => { if (e.origin !== location.origin || e.source !== frameBox.current?.contentWindow || e.data?.from !== "player") return; const m = e.data; if (m.frame != null) setFrame(m.frame); if (m.playing != null) setPlaying(m.playing); if (m.error) setError(m.error); if (m.ready) { setReady(true); setSize({ frames: m.frames, fps: m.fps }); setError(""); } }; addEventListener("message", f); return () => removeEventListener("message", f); }, []);
  useEffect(() => { say({ do: "reload" }); }, [p.at, p.shots]); // eslint-disable-line
  useEffect(() => { localStorage.setItem(KEPT, String(speed)); if (ready) say({ do: "speed", rate: speed }); }, [speed, ready, what]); // eslint-disable-line
  const note = () => { if (!ready) return; say({ do: "pause" }); setNoting(frame); };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (/INPUT|TEXTAREA|BUTTON|SELECT|A/.test((e.target as HTMLElement).tagName)) return; if (e.key === " ") { e.preventDefault(); say({ do: "toggle" }); } if (e.key === "n") { e.preventDefault(); note(); } if (e.key === "<" || e.key === ">") setSpeed((v) => SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(v) + (e.key === ">" ? 1 : -1)))]); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); });
  if (!p.film) return <div className="p-8"><Empty title="Nothing to play yet" action={<RunButton project={p.slug} action="plan">Build the preview</RunButton>}>The preview needs a recorded narration, because every shot is timed to its words. The free test voice will do.</Empty></div>;
  const i = film ? p.shots.findIndex((s) => frame >= s.from && frame < s.from + s.frames) : -1, shot = p.shots[i], scene = b?.scenes.find((s) => s.id === shot?.id), jump = (k: number) => { const s = p.shots[Math.max(0, Math.min(p.shots.length - 1, k))]; if (s) seek(into(s)); };
  const missing = !film && !short?.preview, spot = (f: number) => `${clock(f / size.fps)}${film ? `, ${p.shots.find((s) => f >= s.from && f < s.from + s.frames)?.id ?? ""}` : `, Short ${what}`}`;
  const mine = p.wrong.list.flatMap((x) => (x.note?.what === what && (!film || x.note.shot === shot?.id) ? [x.note] : []));
  return (
    <div className="flex min-h-0 flex-1 flex-col"><div className="flex min-h-0 flex-1 max-lg:flex-col">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col p-5 max-lg:min-h-[45vh]">
        {!!pub?.shorts.length && <div className="mb-3 flex gap-1" role="tablist" aria-label="What to play">{["film", ...pub.shorts.map((s) => s.id)].map((id) => <button key={id} role="tab" aria-selected={what === id} onClick={() => { if (id === what) return; setNoting(null); setWhat(id); setFrame(0); setReady(false); setPlaying(false); setError(""); }} className={cn("rounded-md px-2.5 py-1 text-[13px]", what === id ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground")}>{id === "film" ? "Film" : `Short ${id}`}</button>)}</div>}
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg bg-well">{missing && ["none", "old"].includes(p.shorts.find((s) => s.id === what)?.voice ?? "none") ? <div className="grid h-full place-items-center"><Empty title="This Short has to be recorded first" action={<RunButton project={p.slug} action="voice-shorts" params={{ shorts: what }}>See the cost</RunButton>}>Its pictures are timed to the spoken words, so there is nothing to play before that.</Empty></div> : missing ? <div className="grid h-full place-items-center"><Empty title="This Short has no preview yet" action={<RunButton project={p.slug} action="plan-shorts">Build it</RunButton>}>Takes a few seconds and costs nothing.</Empty></div> : <iframe key={what} ref={frameBox} title="Preview" src={`/player.html?project=${film ? p.slug : `${p.slug}-${what}`}${film ? "" : "&format=tall"}&frame=${what === begin.what ? begin.frame : 0}`} className="size-full border-0" allow="autoplay" />}</div>
        {!missing && <div className="mt-3 flex flex-wrap items-center gap-2"><Button size="icon-sm" variant="ghost" aria-label="Shot before" disabled={!film} onClick={() => jump(shot && frame - shot.from > 45 ? i : i - 1)}><SkipBack /></Button><Button size="icon" aria-label={playing ? "Pause" : "Play"} disabled={!ready} onClick={() => say({ do: "toggle" })}>{playing ? <Pause /> : <Play />}</Button><Button size="icon-sm" variant="ghost" aria-label="Next shot" disabled={!film} onClick={() => jump(i + 1)}><SkipForward /></Button>
          <span className="ml-2 whitespace-nowrap">{clock(frame / size.fps)} <span className="text-muted-foreground">of {clock(size.frames / size.fps)}</span></span>
          <Select value={String(speed)} onValueChange={(v) => setSpeed(Number(v))}><SelectTrigger size="sm" className="ml-2" aria-label="Playback speed" title="Playback speed (< slower, > faster)"><SelectValue /></SelectTrigger><SelectContent>{SPEEDS.map((v) => <SelectItem key={v} value={String(v)}>{v === 1 ? "Normal speed" : `${v}× speed`}</SelectItem>)}</SelectContent></Select>{!film && <input type="range" min={0} max={size.frames - 1} value={frame} aria-label="Position" onChange={(e) => seek(Number(e.target.value))} className="ml-3 flex-1 accent-primary" />}{error && <State level="fail" className="ml-auto">{error}</State>}<Button size="sm" variant="outline" className={cn(film && !error && "ml-auto")} disabled={!ready} title="Note what is wrong at this moment (N)" onClick={note}><Flag />Something’s wrong</Button></div>}
      </div>
      <aside className="w-80 shrink-0 overflow-y-auto border-l p-5 max-lg:w-full max-lg:border-t max-lg:border-l-0" aria-label="This shot">
        {noting != null && <NewNote key={noting} slug={p.slug} what={what} frame={noting} where={spot(noting)} close={() => setNoting(null)} />}
        {mine.length > 0 && <div className="mb-6 border-b pb-6"><NotesHere slug={p.slug} list={mine} see={(n) => seek(n.frame!)} /></div>}
        {film ? shot && <><div className="flex items-start justify-between gap-2"><div><h1 className="text-lg">{kind(shot.visual)}</h1><p className="text-muted-foreground">{shot.id} · {(shot.frames / p.film.fps).toFixed(1)} s</p></div>{scene && <Button asChild size="sm" variant="outline"><Link href={`/film/${p.slug}/storyboard/${shot.id}`} onClick={() => say({ do: "pause" })}><Pencil />Change</Link></Button>}</div>
          {scene ? <><p className="mt-4 text-[15px] leading-relaxed">{b?.lines[scene.line_id]}</p><Link href={`/film/${p.slug}/script/${scene.line_id}`} className="mt-1 inline-block text-[13px] text-muted-foreground underline underline-offset-2 hover:text-foreground">Change the words</Link>{scene.description && <p className="mt-5 text-[13px] text-muted-foreground">{scene.description}</p>}{scene.asset?.credit && <p className="mt-3 text-[13px] text-muted-foreground">{scene.asset.credit}</p>}</> : <p className="mt-4 text-muted-foreground">The title of a chapter, in a pause in the narration.</p>}
          <div className="mt-5">{shot.rendered ? <State level="ok">Rendered as it stands</State> : <State level="warn">Changed since the last render</State>}{shot.three && shot.three !== "final" && <p className="mt-2 text-[13px] text-muted-foreground">The 3D here is {shot.three === "draft" ? "a draft" : shot.three === "old" ? "an older version" : "drawn live"}. The real one is made when you render.</p>}</div></>
          : short && <><h1 className="text-lg">{short.title}</h1><p className="mt-1 text-muted-foreground">{short.why}</p><ol className="mt-5 space-y-2.5">{short.lines.map((l) => <li key={l.id} className="leading-relaxed">{l.text}</li>)}</ol></>}
      </aside></div>
      {film && <Strip p={p} selected={shot?.id} frame={frame} onPick={(_, f) => seek(f)} />}</div>
  );
}
