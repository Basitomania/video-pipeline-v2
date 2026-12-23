import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { Lightbulb, LoaderCircle, RefreshCw } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { IDEAS, ApiError, api, qc, useTrending, type Trend, type Trending } from "@/lib/api";
import { ago, count, many } from "@/lib/format";
import { Empty, Loading, Notes, Oops, Page, Tab } from "@/parts/bits";
import { Watch } from "@/pages/ideas";
import { Rising } from "@/pages/rising";

type Period = "week" | "month";
const PERIODS: [Period, string][] = [["week", "This week"], ["month", "This month"]];

// A video as YouTube shows it, and the way from there to a film of yours.
const Card = ({ v }: { v: Trend }) => (
  <li className="flex flex-col">
    <a href={`https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer" className="group block">
      <span className="relative block aspect-video overflow-hidden rounded-md bg-well">{v.picture && <img src={v.picture} alt="" loading="lazy" className="size-full object-cover" />}<span className="absolute right-1.5 bottom-1.5 rounded bg-black/80 px-1.5 text-xs leading-5 text-white">{v.minutes} min</span></span>
      <span className="mt-2 line-clamp-2 font-medium text-pretty group-hover:underline">{v.title}</span></a>
    <p className="mt-0.5 text-[13px] text-muted-foreground"><span className="block truncate">{v.channel}</span>{v.views != null ? `${count(v.views)} views` : "Views hidden"} · {ago(v.published)}</p>
    <div className="mt-auto pt-2"><Button asChild variant="outline" size="xs"><Link href={`/ideas?${new URLSearchParams({ about: v.title })}`} aria-label={`Find the history behind “${v.title}”`}><Lightbulb />Find its history</Link></Button></div>
  </li>
);

function List({ period, group, pick }: { period: Period; group: string; pick: (id: string) => void }) {
  const q = useTrending(period), asked = useRef(false), d = q.data, read = d?.read;
  const pull = useMutation<Trending, ApiError>({ mutationFn: () => api<Trending>(`/trending/${period}`, "POST", {}), onSuccess: (x) => qc.setQueryData(["p", IDEAS, "trending", period], x) });
  // Read again on its own when the last reading is old, once for each time the page is opened. After an error it waits for you.
  useEffect(() => { if (d?.setup.youtube && !d.read?.fresh && !asked.current) { asked.current = true; pull.mutate(); } }, [d]); // eslint-disable-line
  if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!d) return <Loading />;
  if (!d.setup.youtube) return <Empty title="No YouTube key yet" action={<Watch d={d} />}>Create a free key for “YouTube Data API v3” in Google Cloud and add YOUTUBE_API_KEY=... to the .env file in video-pipeline-v2. Then open this page again.</Empty>;
  const shown = read?.groups.find((g) => g.id === group) ?? read?.groups[0];
  return <>
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[13px] text-muted-foreground"><p role="status">{pull.isPending ? <span className="inline-flex items-center gap-2"><LoaderCircle className="size-3.5 animate-spin" />Asking YouTube</span> : read ? `From YouTube, read ${ago(read.at)}` : ""}</p>
      <div className="flex items-center gap-1"><Watch d={d} /><Button variant="ghost" size="sm" disabled={pull.isPending} title={`Free: ${d.calls} of the 100 searches YouTube gives you a day`} onClick={() => pull.mutate()}><RefreshCw />Refresh</Button></div></div>
    {pull.isError && <div className="mb-5"><Notes list={[{ level: "warn", text: `${pull.error.message}.${read ? " This is the last list that was read." : ""}` }]} /></div>}
    {!!read?.missing.length && <div className="mb-5"><Notes list={[{ level: "warn", text: `YouTube has no channel ${read.missing.join(", ")}` }]} /></div>}
    {read && shown ? <><div className="mb-5 flex flex-wrap gap-1" role="group" aria-label="What to show">{read.groups.map((g) => <Tab key={g.id} on={g.id === shown.id} pick={() => pick(g.id)} label={g.name} n={g.videos.length} />)}</div>
      {shown.videos.length ? <ul className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">{shown.videos.map((v) => <Card key={v.id} v={v} />)}</ul> : <Empty title="Nothing new here">YouTube found no video in English for {shown.name} in this time. Try the whole month, or other searches under “What to look at”.</Empty>}</>
      : pull.isPending ? <Loading /> : <Empty title="Nothing read yet" action={<Button onClick={() => pull.mutate()}>Ask YouTube</Button>}>{`It is free: ${many(d.calls, "search", "searches")} of the 100 a day.`}</Empty>}
  </>;
}

export function TrendingPage() {
  const searches = useParams<{ what?: string }>().what === "searches", [, go] = useLocation(), [period, setPeriod] = useState<Period>("week"), [group, setGroup] = useState("news");
  useEffect(() => { document.title = "Trending · Studio"; return () => { document.title = "Studio"; }; }, []);
  return <Page title="Trending" note={searches ? "What people search for on YouTube, and what is growing fastest. Take one to Ideas to find the history behind it." : "The most watched new videos on YouTube, in English and without Shorts. Take one to Ideas to find the history behind it."}
    actions={<div className="flex gap-1" role="group" aria-label="What to look at">{PERIODS.map(([id, name]) => <Button key={id} size="sm" variant={!searches && period === id ? "secondary" : "ghost"} aria-pressed={!searches && period === id} onClick={() => { setPeriod(id); if (searches) go("/trending"); }}>{name}</Button>)}<Button size="sm" variant={searches ? "secondary" : "ghost"} aria-pressed={searches} onClick={() => go("/trending/searches")}>Rising searches</Button></div>}>
    {searches ? <Rising /> : <List key={period} period={period} group={group} pick={setGroup} />}
  </Page>;
}
