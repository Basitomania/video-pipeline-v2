import type { ReactNode } from "react";
import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApprovals, type Project } from "@/lib/api";
import { ago, clock, many, money, plain, size, took } from "@/lib/format";
import { Notes, Page, State, stageLevel, stageWord } from "@/parts/bits";
import { ScreenNote } from "@/parts/right";
import { RunButton } from "@/parts/run";
import { waitingCount } from "@/pages/approvals";

// The one thing to do now. Everything else on the page is there to be checked, not worked through.
function Next({ p }: { p: Project }) {
  const { data: wait } = useApprovals(p.slug), st = Object.fromEntries(p.stages.map((s) => [s.id, s])), to = (x: string) => `/film/${p.slug}/${x}`, n = wait ? waitingCount(wait) : 0;
  const changed = p.shots.filter((s) => !s.rendered).length, wrong = p.todo.filter((t) => t.level === "fail"), go = (x: string, label: string) => <Button asChild><Link href={to(x)}>{label}<ArrowRight /></Link></Button>, act = (action: string, label: string) => <RunButton project={p.slug} action={action}>{label}</RunButton>;
  const [title, text, button]: [string, string, ReactNode] =
    st.script.state === "not run" ? ["Write the script", "Claude researches the topic and plans every picture. You see the cost first.", act("script", "See the cost")]
    : st.script.state === "failed" ? ["The script did not finish", "What it finished is kept, so it carries on from there.", act("script", "Carry on")]
    : st.assets.state === "not run" ? ["Find the pictures", "Searches public archives for every photo and document. Nothing is downloaded yet.", act("find-pictures", "Search the archives")]
    : n > 0 ? [`${many(n, "thing")} to approve`, "Pictures, film, posts or map data are picked and waiting for your yes.", go("approvals", "Review them")]
    : ["not run", "stale", "check failed"].includes(st.voice.state) ? [st.voice.state === "not run" ? "Record the narration" : "Record the changed lines", st.voice.stale ?? "Read the script through first: recording costs money, reading does not.", <><RunButton project={p.slug} action="voice">See the cost</RunButton>{st.voice.state === "not run" && <RunButton project={p.slug} action="test-voice" variant="outline">Use the free test voice</RunButton>}</>]
    : ["not run", "stale", "failed"].includes(st.plan.state) ? ["Update the preview", "Puts your latest words and pictures on the timeline. Takes a few seconds.", act("plan", "Update it")]
    : !p.video || p.video.old || changed > 0 ? [p.video ? "Render the changes" : "Render the film", p.video ? `${many(changed, "shot")} changed since the last render. The others are kept.` : "Watch the preview first. Only changed shots are rendered after this.", <>{act("render", p.video ? `Render ${many(changed, "shot")}` : "Render the film")}<Button asChild variant="outline"><Link href={to("preview")}>Watch the preview</Link></Button></>]
    : st.render.state === "check failed" ? ["The film failed a check", "See what is wrong below, then render it again.", act("render", "Render again")]
    : !p.pack.built || p.pack.stale ? ["Build the upload package", "Thumbnails, description, chapters and subtitles to match this film.", act("package", "Build it")]
    : wrong.length ? [`${many(wrong.length, "thing")} to check before you upload`, "The film is made and its package matches. Each red note below is a mistake to put right, or something true that the fact sheet does not say: then press “This is right”.", <>{wrong[0].scene && go(`storyboard/${wrong[0].scene}`, "See the first one")}<Button asChild variant={wrong[0].scene ? "outline" : "default"}><Link href={to("publish")}>Go to Publish</Link></Button></>]
    : ["Ready to upload", p.todo.some((t) => t.level === "warn") ? "The film and its package match, and nothing has failed a check. The notes below are worth a look." : "The film and its package match and every check passed.", go("publish", "Go to Publish")];
  return <section className="flex flex-wrap items-center justify-between gap-5 rounded-xl bg-card px-6 py-5"><div className="min-w-0"><p className="text-lg font-semibold tracking-tight">{title}</p><p className="mt-0.5 max-w-[62ch] text-muted-foreground">{text}</p></div><div className="flex flex-wrap gap-2">{button}</div></section>;
}

export function Overview({ p }: { p: Project; sel: string | null }) {
  const action: Record<string, ReactNode> = {
    script: <Button asChild variant="ghost" size="sm"><Link href={`/film/${p.slug}/script`}>Open</Link></Button>,
    assets: <RunButton project={p.slug} action="find-pictures" variant="ghost" size="sm">Search again</RunButton>, voice: <RunButton project={p.slug} action="voice" variant="ghost" size="sm" then={undefined}>{p.stages[2].state === "done" ? "Check" : "Record"}</RunButton>,
    plan: <RunButton project={p.slug} action="plan" variant="ghost" size="sm">Update</RunButton>, render: <RunButton project={p.slug} action="render" variant="ghost" size="sm">Render</RunButton>,
  };
  const mix = p.mix.now, side: Record<string, string> = { render3d: "three", footage: "find-film" };
  return (
    <Page title={p.title} note={[p.film && `${clock(p.film.seconds)} long`, p.video && `last render ${ago(p.video.at)}, ${size(p.video.mb)}`, `${money(p.spent.total)} spent${p.spent.notCounted.length ? `, not counting ${p.spent.notCounted.join(", ")}` : ""}`].filter(Boolean).join(" · ")}>
      <Next p={p} />
      <div className="mt-10 grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section><h2 className="mb-2">Stages</h2>
          <table className="w-full"><tbody className="divide-y border-y">{p.stages.map((s) => <tr key={s.id}><th scope="row" className="w-24 py-2.5 text-left font-medium">{s.name === "Assets" ? "Pictures" : s.name === "Plan" ? "Preview" : s.name}</th>
            <td className="py-2.5 pr-4"><State level={stageLevel(s.state)}>{stageWord(s.state)}</State>{s.stale && <p className="text-[13px] text-muted-foreground">{s.stale}</p>}{s.state === "failed" && s.last?.error && <p className="line-clamp-2 text-[13px] text-muted-foreground">{s.last.error.split("\n")[0]}</p>}</td>
            <td className="py-2.5 pr-4 text-right text-[13px] whitespace-nowrap text-muted-foreground max-md:hidden">{s.when && ago(s.when)}{s.last?.ms ? ` · ${took(s.last.ms)}` : ""}</td><td className="w-16 py-2.5 pr-2 text-right text-[13px] text-muted-foreground">{s.spent ? money(s.spent) : ""}</td><td className="w-28 py-1.5 text-right">{action[s.id]}</td></tr>)}
            {p.side.map((s) => <tr key={s.id}><th scope="row" className="py-2.5 text-left font-normal text-muted-foreground">{s.name}</th><td className="py-2.5"><State level={stageLevel(s.state)}>{stageWord(s.state)}</State>{!!s.failedSteps && <p className="text-[13px] text-muted-foreground">{many(s.failedSteps, "scene")} failed</p>}</td><td className="py-2.5 pr-4 text-right text-[13px] whitespace-nowrap text-muted-foreground max-md:hidden">{s.last && `${ago(s.last.t)} · ${took(s.last.ms)}`}</td><td /><td className="py-1.5 text-right">{side[s.id] && <RunButton project={p.slug} action={side[s.id]} variant="ghost" size="sm">{s.id === "footage" ? "Search again" : "Render"}</RunButton>}</td></tr>)}</tbody></table>
          {!!p.film?.chapters.length && <><h2 className="mt-9 mb-2">Chapters</h2><table className="w-full"><tbody className="divide-y border-y">{p.film.chapters.map((c) => <tr key={c.id}><th scope="row" className="py-2.5 pr-4 text-left font-medium">{c.title}<span className="block text-[13px] font-normal text-muted-foreground">{clock(c.start)} · {clock(c.seconds)} long · {c.final === c.shots ? `all ${c.shots} shots rendered` : `${c.final} of ${c.shots} shots rendered`}</span></th>
            <td className="py-2 text-right whitespace-nowrap">{c.preview && <Button asChild variant="ghost" size="sm"><a href={`/media/out/preview/${p.slug}/${c.id}.draft.mp4`} target="_blank" rel="noreferrer">Last draft</a></Button>}<RunButton project={p.slug} action="render" params={{ chapter: c.id, draft: true }} variant="ghost" size="sm">Render a draft</RunButton></td></tr>)}</tbody></table></>}
        </section>
        <div className="space-y-9">
          <section><h2 className="mb-2.5">Worth a look</h2>{p.todo.length ? <div className="space-y-3">{p.todo.filter((t) => t.path && t.scene).map((t) => <ScreenNote key={`${t.scene}${t.path}`} slug={p.slug} scene={t.scene!} path={t.path!} level={t.level} says={t.says ?? t.text} shot />)}<Notes list={p.todo.filter((t) => !t.path).map((t) => ({ level: t.level, text: plain(t.text) }))} /></div> : <p className="text-muted-foreground">Nothing. Every check passed.</p>}{p.checks.script?.some((c) => c.name === "What is on screen was fact-checked" && c.level === "warn") && <RunButton project={p.slug} action="check-screen" variant="outline" size="sm" className="mt-3">Fact-check what is on screen</RunButton>}</section>
          {mix && <section><h2 className="mb-2.5">Screen time{p.mix.target && <span className="ml-2 text-[13px] font-normal text-muted-foreground">mark: your target</span>}</h2><ul className="space-y-2">{Object.entries(p.mix.kinds).map(([k, name]) => { const v = mix[k] ?? 0, t = p.mix.target?.[k]; return <li key={k} className="grid grid-cols-[7.5rem_1fr_2.5rem] items-center gap-3 text-[13px]"><span className="truncate">{name}</span><span className="relative h-2 rounded-sm bg-muted"><i className="absolute inset-y-0 left-0 rounded-sm bg-foreground/55" style={{ width: `${Math.min(100, v * 2.5)}%` }} />{t != null && <i className="absolute -inset-y-0.5 w-0.5 bg-foreground" style={{ left: `${Math.min(99, t * 2.5)}%` }} />}</span><span className="text-right text-muted-foreground">{Math.round(v)}%</span></li>; })}</ul></section>}
        </div>
      </div>
    </Page>
  );
}
