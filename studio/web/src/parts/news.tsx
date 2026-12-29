import type { News } from "@/lib/api";
import { ago, many } from "@/lib/format";
import { Notes } from "@/parts/bits";
import { RunButton } from "@/parts/run";
import { StillSaid, StillTrue } from "@/parts/still";

// Is what the film says about today still so? Asked before recording and again before uploading.
export function NewsCheck({ slug, news, when }: { slug: string; news: News; when: string }) {
  const good = news && news.fresh && !news.changed && !news.unclear && !news.edited.length;
  const list = !news ? [{ level: "info" as const, text: `Not checked yet. Worth doing ${when}: the news may have moved since the script was written.` }]
    : [...(news.edited.length ? [{ level: "warn" as const, text: `${many(news.edited.length, "line or title", "lines and titles")} changed since the check` }] : []), ...(!news.fresh ? [{ level: "warn" as const, text: "That is over a week ago. Check again before you upload" }] : []), ...(good ? [{ level: "ok" as const, text: news.items.length ? `${many(news.items.length, "statement")} about today, all still true` : "Nothing in the film speaks of the present" }] : [])];
  const ask = news?.items.filter((i) => i.status !== "holds" && !i.said) ?? [];
  return <section className="rounded-lg bg-card px-5 py-4"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1 basis-80"><h2>Is it still true today?</h2>{news && <p className="text-[13px] text-muted-foreground">Checked {ago(news.at)}. {news.summary}</p>}{ask.map((i) => <div key={i.id} className="mt-3"><Notes list={[{ level: i.status === "changed" ? "fail" : "warn", text: `${i.id}: ${i.status === "changed" ? "no longer so" : "no recent source"}. ${i.now}` }]} /><div className="pl-5.5 text-[13px]"><StillTrue slug={slug} id={i.id} /></div></div>)}{news && <StillSaid slug={slug} items={news.items} />}<div className="mt-2"><Notes list={list} /></div></div><RunButton project={slug} action="check-news" variant={good ? "ghost" : "outline"} size="sm">{news ? "Check again" : "Check the news"}</RunButton></div></section>;
}
