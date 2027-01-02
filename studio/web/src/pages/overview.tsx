import type { ComponentProps, ReactNode } from "react";
import { Link } from "wouter";
import { ArrowRight, Check, Circle, Flag, Minus, XCircle } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { openNow, type Project, type StepButton } from "@/lib/api";
import { ago, clock, many, money, size, took } from "@/lib/format";
import { Page, State, stageLevel, stageUp, stageWord } from "@/parts/bits";
import { RunButton } from "@/parts/run";
import { Found } from "@/pages/corrections";
import { ShortsBrief } from "@/pages/shorts";

// What starts a step, or leads to where it is done.
const Do = ({ p, b, ...rest }: { p: Project; b: StepButton } & Pick<ComponentProps<typeof Button>, "variant" | "size">) => b.action ? <RunButton project={p.slug} action={b.action} params={b.params} {...rest}>{b.label}</RunButton>
  : <Button asChild {...rest}><Link href={b.href ?? `/film/${p.slug}/${b.to}`}>{b.label}{!rest.variant && <ArrowRight />}</Link></Button>;

// The one thing to do now, worked out by the program (tools/lib/next.mjs), and what comes after it.
function Next({ p }: { p: Project }) {
  const up = p.online?.film, x = p.next, changed = p.shots.some((s) => !s.rendered), off = p.left.filter((l) => l.state === "off");
  const box = (title: string, text: ReactNode, buttons: ReactNode, level?: "fail") => <section aria-label="What comes next" className="flex flex-wrap items-center justify-between gap-5 rounded-xl bg-card px-6 py-5"><div className="min-w-0"><p className="flex items-center gap-2 text-lg font-semibold tracking-tight">{level && <XCircle aria-hidden className="size-4.5 shrink-0 text-fail" />}{title}</p><div className="mt-0.5 max-w-[62ch] space-y-1.5 break-words text-muted-foreground">{text}</div></div><div className="flex flex-wrap gap-2">{buttons}</div></section>;
  // Once it is up, what is left is the Shorts. A change to the film is for another upload.
  if (up) return box("The film is on YouTube", <p>{x ? `${x.title}. ${x.text}` : "So are its Shorts."}{up.newer || changed || p.video?.old ? " You changed the film since: YouTube cannot swap a video’s file, so that is only for a new upload." : ""}</p>, <><Button asChild variant={x ? "outline" : "default"}><a href={up.url} target="_blank" rel="noreferrer">Watch it there</a></Button>{x?.buttons.map((b) => <Do key={b.label} p={p} b={b} />)}</>);
  if (!x) return box("Restart the Studio to see what comes next", <p>It was updated while it was open. Press Ctrl-C in its terminal, then run npm run studio.</p>, null);
  const then = x.then.slice(0, 3).map((n) => n.replace(/^The /, "the ").replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()));
  return box(x.title, <><p>{x.text}{x.id === "upload" && off.length > 0 ? ` ${off.map((o) => `${o.name}: ${o.text.charAt(0).toLowerCase()}${o.text.slice(1)}`).join(". ")}.` : ""}</p>{x.need && <p className="text-warn">{x.need}</p>}{then.length > 0 && <p className="text-[13px]">After that: {then.join(", ")}{x.then.length > 3 ? ", and so on" : ""}.</p>}</>,
    x.buttons.map((b, i) => <Do key={b.label} p={p} b={b} variant={i ? "outline" : undefined} />), x.state === "fail" ? "fail" : undefined);
}

// Every step in the order the work goes. The ones you can take now have a button: those up to the first that cannot be gone past.
function Steps({ p }: { p: Project }) {
  const all = p.steps ?? [], open = all.filter((x) => x.state === "todo" || x.state === "fail"), hard = open.findIndex((x) => !x.soft), can = new Set(open.slice(0, hard < 0 ? undefined : hard + 1).map((x) => x.id));
  if (!all.length || p.online?.film) return null;
  return <section><h2 className="mb-2.5">Step by step</h2><ol className="divide-y border-y">{all.map((x) => { const now = x.id === p.next?.id, todo = open.includes(x); return <li key={x.id} aria-current={now ? "step" : undefined} className="flex items-center gap-2.5 py-1.5 text-[13px]">
    {now ? <ArrowRight aria-label="Now" className="size-3.5 shrink-0" /> : x.state === "fail" ? <XCircle aria-label="Failed" className="size-3.5 shrink-0 text-fail" /> : x.state === "ok" ? <Check aria-label="Done" className="size-3.5 shrink-0 text-ok" /> : x.state === "off" ? <Minus aria-label="Ticked off" className="size-3.5 shrink-0 text-muted-foreground" /> : <Circle aria-label="To do" className="size-3.5 shrink-0 text-muted-foreground" />}
    <span className={cn("min-w-0 flex-1 py-1", now && "font-medium", !todo && "text-muted-foreground")}>{todo ? x.title : x.name}{x.need && <span className="block font-normal text-warn">{x.need}</span>}</span>{!now && can.has(x.id) && x.buttons?.[0] && <Do p={p} b={x.buttons[0]} variant="ghost" size="xs" />}</li>; })}</ol></section>;
}

export function Overview({ p }: { p: Project; sel: string | null }) {
  const action: Record<string, ReactNode> = {
    script: <Button asChild variant="ghost" size="sm"><Link href={`/film/${p.slug}/script`}>Open</Link></Button>,
    assets: <RunButton project={p.slug} action="find-pictures" variant="ghost" size="sm">Search again</RunButton>, voice: <RunButton project={p.slug} action="voice" variant="ghost" size="sm" then={undefined}>{p.stages[2].state === "done" ? "Check" : "Record"}</RunButton>,
    plan: <RunButton project={p.slug} action="plan" variant="ghost" size="sm">Update</RunButton>, render: <RunButton project={p.slug} action="render" variant="ghost" size="sm">Render</RunButton>,
  };
  const also = p.todo.filter((t) => t.step && t.say), open = openNow(p), later = p.wrong.list.length - open.length, up = !!p.online?.film, mix = p.mix.now, side: Record<string, string> = { render3d: "three", footage: "find-film" };
  return (
    <Page title={p.title} note={[p.film && `${clock(p.film.seconds)} long`, p.video && `last render ${ago(p.video.at)}, ${size(p.video.mb)}`, `${money(p.spent.total)} spent${p.spent.notCounted.length ? `, not counting ${p.spent.notCounted.join(", ")}` : ""}`].filter(Boolean).join(" · ")}>
      <Next p={p} />
      <div className="mt-10 grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section><h2 className="mb-2">Stages</h2>
          <table className="w-full"><tbody className="divide-y border-y">{p.stages.map((s) => <tr key={s.id}><th scope="row" className="w-24 py-2.5 pr-3 text-left font-medium">{s.name === "Assets" ? "Pictures" : s.name === "Plan" ? "Preview" : s.name}</th>
            <td className="py-2.5 pr-4"><State level={stageLevel(stageUp(s.state, up))}>{s.id === "assets" && s.state === "stale" && !up ? "Not complete" : stageWord(stageUp(s.state, up))}</State>{s.stale && <p className="text-[13px] text-muted-foreground">{s.stale}</p>}{s.state === "failed" && s.last?.error && <p className="line-clamp-2 text-[13px] text-muted-foreground">{s.last.error.split("\n")[0]}</p>}</td>
            <td className="py-2.5 pr-4 text-right text-[13px] whitespace-nowrap text-muted-foreground max-md:hidden">{s.when && ago(s.when)}{s.last?.ms ? ` · ${took(s.last.ms)}` : ""}</td><td className="w-16 py-2.5 pr-2 text-right text-[13px] text-muted-foreground">{s.spent ? money(s.spent) : ""}</td><td className="w-28 py-1.5 text-right">{action[s.id]}</td></tr>)}
            {p.side.map((s) => <tr key={s.id}><th scope="row" className="py-2.5 pr-3 text-left font-normal text-muted-foreground">{s.name}</th><td className="py-2.5"><State level={stageLevel(s.state)}>{stageWord(s.state)}</State>{!!s.failedSteps && <p className="text-[13px] text-muted-foreground">{many(s.failedSteps, "scene")} failed</p>}</td><td className="py-2.5 pr-4 text-right text-[13px] whitespace-nowrap text-muted-foreground max-md:hidden">{s.last && `${ago(s.last.t)} · ${took(s.last.ms)}`}</td><td /><td className="py-1.5 text-right">{side[s.id] && <RunButton project={p.slug} action={side[s.id]} variant="ghost" size="sm">{s.id === "footage" ? "Search again" : "Render"}</RunButton>}</td></tr>)}</tbody></table>
          {!!p.film?.chapters.length && <><h2 className="mt-9 mb-2">Chapters</h2><table className="w-full"><tbody className="divide-y border-y">{p.film.chapters.map((c) => <tr key={c.id}><th scope="row" className="py-2.5 pr-4 text-left font-medium">{c.title}<span className="block text-[13px] font-normal text-muted-foreground">{clock(c.start)} · {clock(c.seconds)} long · {c.final === c.shots ? `all ${c.shots} shots rendered` : `${c.final} of ${c.shots} shots rendered`}</span></th>
            <td className="py-2 text-right whitespace-nowrap"><Button asChild variant="ghost" size="sm"><Link href={`/film/${p.slug}/preview?chapter=${c.id}`}>Preview</Link></Button>{c.final < c.shots && <>{c.preview && <Button asChild variant="ghost" size="sm"><a href={`/media/out/preview/${p.slug}/${c.id}.draft.mp4`} target="_blank" rel="noreferrer">Last draft</a></Button>}<RunButton project={p.slug} action="render" params={{ chapter: c.id, draft: true }} variant="ghost" size="sm">Render a draft</RunButton></>}</td></tr>)}</tbody></table></>}
        </section>
        <div className="space-y-9">
          <Steps p={p} />
          <section><div className="mb-2.5 flex items-baseline justify-between gap-3"><h2>Corrections</h2>{open.length > 0 && <Link href={`/film/${p.slug}/corrections`} className="text-[13px] text-muted-foreground underline underline-offset-2 hover:text-foreground">See all {open.length}</Link>}</div>
            {open.length ? <div className="space-y-3">{open.slice(0, 4).map((x) => x.note ? <Link key={x.id} href={`/film/${p.slug}/corrections`} className="flex gap-2 text-[13px] leading-snug hover:underline"><Flag className={cn("mt-0.5 size-3.5 shrink-0", x.note.now === "look" ? "text-warn" : "text-fail")} /><span className="line-clamp-2"><b className="font-medium">{x.note.shot}</b> {x.text}{x.note.now === "look" && <span className="text-live"> Look again</span>}</span></Link> : <Found key={`${x.kind}${x.id}`} slug={p.slug} x={x} />)}</div> : <p className="text-muted-foreground">Nothing is open.{later > 0 && <> <Link href={`/film/${p.slug}/corrections`} className="underline underline-offset-2 hover:text-foreground">{many(later, "thing")}</Link> {later === 1 ? "is" : "are"} kept for a new upload.</>}</p>}</section>
          {(p.shorts.length > 0 || p.video) && <section><h2 className="mb-2.5">Shorts</h2><ShortsBrief slug={p.slug} /></section>}
          {also.length > 0 && <section><h2 className="mb-2.5">Did not work</h2><ul className="space-y-3">{also.map((t) => <li key={t.say} className="flex gap-2 text-[13px] leading-snug"><XCircle aria-label="Failed" className="mt-0.5 size-3.5 shrink-0 text-fail" /><div className="min-w-0"><p className="break-words">{t.say}</p>{t.act && <RunButton project={p.slug} action={t.act} size="xs" variant="outline" className="mt-1.5">Try again</RunButton>}</div></li>)}</ul></section>}
          {mix && <section><h2 className="mb-2.5">Screen time{p.mix.target && <span className="ml-2 text-[13px] font-normal text-muted-foreground">mark: your target</span>}</h2><ul className="space-y-2">{Object.entries(p.mix.kinds).map(([k, name]) => { const v = mix[k] ?? 0, t = p.mix.target?.[k]; return <li key={k} className="grid grid-cols-[7.5rem_1fr_2.5rem] items-center gap-3 text-[13px]"><span className="truncate">{name}</span><span className="relative h-2 rounded-sm bg-muted"><i className="absolute inset-y-0 left-0 rounded-sm bg-foreground/55" style={{ width: `${Math.min(100, v * 2.5)}%` }} />{t != null && <i className="absolute -inset-y-0.5 w-0.5 bg-foreground" style={{ left: `${Math.min(99, t * 2.5)}%` }} />}</span><span className="text-right text-muted-foreground">{Math.round(v)}%</span></li>; })}</ul></section>}
        </div>
      </div>
    </Page>
  );
}
