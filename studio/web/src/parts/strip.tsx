import { useRef, useState, type KeyboardEvent } from "react";
import { cn } from "cn";
import { notesOf, type Project } from "@/lib/api";
import { clock, kind } from "@/lib/format";

// The whole film, one block for each shot, as wide as it is long. Filled: rendered as it stands. Hollow: changed since, so
// it will be rendered again. It is on every page of a project and always means the same thing. With `chapter`, that chapter alone.
export function Strip({ p, selected, frame, chapter, onPick }: { p: Project; chapter?: string | null; selected?: string | null; frame?: number | null; onPick: (id: string, frame: number) => void }) {
  const box = useRef<HTMLDivElement>(null), [stop, setStop] = useState<string | null>(null), [over, setOver] = useState<{ id: string; x: number } | null>(null);
  if (!p.film || !p.shots.length) return null;
  const part = chapter ? p.shots.filter((s) => s.chapter === chapter) : [], shots = part.length ? part : p.shots, chapters = part.length ? p.film.chapters.filter((c) => c.id === chapter) : p.film.chapters;
  const start = part.length ? part[0].from : 0, total = part.length ? part.at(-1)!.from + part.at(-1)!.frames - start : p.film.frames, up = !!p.online?.film, level = Object.fromEntries([...p.scenes.map((s) => [s.id, s.level]), ...notesOf(p, () => true).map((n) => [n.shot, "fail"])]), hot = over && shots.find((s) => s.id === over.id), todo = shots.filter((s) => !s.rendered).length;
  // One stop for Tab, whatever the number of shots: where you last were in the strip, else the shot that is chosen. The arrows go from shot to shot.
  const at = Math.max(0, shots.findIndex((s) => s.id === (stop ?? selected))), step = (e: KeyboardEvent) => { const i = shots.findIndex((s) => s.id === (e.target as HTMLElement).dataset.shot), to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: shots.length - 1 }[e.key]; if (i < 0 || to === undefined || e.metaKey || e.altKey || e.ctrlKey) return; e.preventDefault(); (box.current?.querySelectorAll("[data-shot]")[to] as HTMLElement | undefined)?.focus(); };
  return (
    <div className="relative border-t bg-rail px-4 pt-2 pb-3">
      <div className={cn("mb-1 flex h-5 text-xs text-muted-foreground", !todo && "max-md:hidden")}>{chapters.map((c, i) => { const end = chapters[i + 1]?.start ?? p.film!.seconds; return <span key={c.id} className="truncate pr-3 max-md:invisible" style={{ width: part.length ? "100%" : `${((end - c.start) / p.film!.seconds) * 100}%` }}>{c.title}</span>; })}</div>
      <div ref={box} className="relative flex h-9 gap-px" role="listbox" aria-orientation="horizontal" aria-label="Shots in the film" onKeyDown={step} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setStop(null); }} onMouseLeave={() => setOver(null)}>
        {shots.map((s, i) => <button key={s.id} data-shot={s.id} tabIndex={i === at ? 0 : -1} role="option" aria-selected={s.id === selected} aria-label={`${s.id}, ${kind(s.visual)}, ${(s.frames / p.film!.fps).toFixed(1)} seconds${s.rendered ? "" : ", changed since the last render"}`}
          onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(), b = box.current!.getBoundingClientRect(); setOver({ id: s.id, x: r.left - b.left + r.width / 2 }); }} onFocus={(e) => { setStop(s.id); const r = e.currentTarget.getBoundingClientRect(), b = box.current!.getBoundingClientRect(); setOver({ id: s.id, x: r.left - b.left + r.width / 2 }); }} onBlur={() => setOver(null)}
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onPick(s.id, !e.detail ? s.from : Math.min(s.from + s.frames - 1, s.from + Math.round(((e.clientX - r.left) / r.width || 0) * s.frames))); }}
          style={{ flexGrow: s.frames, flexBasis: 0 }} className={cn("relative min-w-0 rounded-[3px] transition-colors", s.rendered ? (s.visual === "chapter_card" ? "bg-foreground/12 hover:bg-foreground/30" : "bg-foreground/25 hover:bg-foreground/45") : "border border-foreground/45 hover:bg-foreground/15", s.id === selected && "!border-primary !bg-primary")}>
          {["warn", "fail"].includes(level[s.id]) && <i className={cn("absolute inset-x-0 -bottom-1.5 mx-auto size-1 rounded-full", up ? "bg-muted-foreground/60" : level[s.id] === "fail" ? "bg-fail" : "bg-warn")} />}</button>)}
        {frame != null && <i className="pointer-events-none absolute -inset-y-1 w-0.5 rounded bg-primary shadow-[0_0_0_1.5px_var(--rail)]" style={{ left: `${Math.max(0, Math.min(1, (frame - start) / total)) * 100}%` }} />}
        {hot && <div className="pointer-events-none absolute bottom-12 z-30 max-md:hidden w-56 -translate-x-1/2 overflow-hidden rounded-lg border bg-popover shadow-xl shadow-black/40" style={{ left: `clamp(7rem, ${over!.x}px, calc(100% - 7rem))` }}>
          {p.thumbs[hot.id] && <img src={`/media/project/${p.slug}/runs/${p.thumbs[hot.id]}`} alt="" className="aspect-video w-full bg-well object-cover" />}
          <div className="px-3 py-2 text-[13px]"><b className="font-medium">{kind(hot.visual)}</b><span className="float-right text-muted-foreground">{clock(hot.from / p.film.fps)}</span><div className="text-muted-foreground">{hot.id} · {(hot.frames / p.film.fps).toFixed(1)} s{hot.rendered ? "" : " · changed"}</div></div></div>}
      </div>
      {todo > 0 && <span className="absolute top-2 right-4 bg-rail pl-3 text-xs text-muted-foreground">{todo} of {shots.length} shots changed since the last render</span>}
    </div>
  );
}
